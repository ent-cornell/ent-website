// Picks the account for a verified Google identity. The order follows the SPEC:
//   1. an account already exists for the Google sub: refresh its details;
//   2. the roster knows the email, or the NetID of a @cornell.edu address, and Google hosts
//      that address: an active member linked to that person (pending, when another account
//      already holds the profile);
//   3. a valid invite: an active account with the invite's role, consumed atomically;
//   4. otherwise a pending account that an admin approves.
// A pending account goes through steps 2 and 3 again at every sign-in, so adding someone to the
// roster or sending them an invite is enough to let them in. Roster emails and NetIDs are set
// by admins (or by the member on their own profile) and never come from enrichment.
// Returns { account, decision, inviteId? }; decision is existing, roster, roster_taken,
// roster_unconfirmed, invite, pending or disabled.
import { INVITE_TOKEN, sha256Hex } from "../ids.js";

const CORNELL_SUFFIX = "@cornell.edu";
const PROFILE_TAKEN = { status: "pending", requestNote: "profile already linked" };
const NOT_HOSTED = {
  status: "pending",
  requestNote: "on the roster, but Google doesn't host this email",
};

function profileFields(identity) {
  return {
    email: identity.email,
    emailVerified: true,
    name: identity.name,
    pictureUrl: identity.picture,
  };
}

function findRosterMatch(store, identity) {
  const { email } = identity;
  const netid = email.endsWith(CORNELL_SUFFIX) ? email.slice(0, -CORNELL_SUFFIX.length) : null;
  return store.people.findForSignIn({ email, netid });
}

const rosterVia = (match) => (match.matchedOn === "netid" ? "roster_netid" : "roster_email");

// Google speaks for an address only when it hosts it: Gmail, or a Workspace domain (the hd
// claim). For any other address email_verified only means the address worked when the Google
// account was made, and its owner may have lost the mailbox since. So only an address Google
// hosts is matched against the roster; anyone else goes through an invite or an admin.
const GMAIL = ["@gmail.com", "@googlemail.com"];

function googleHostsEmail(identity) {
  return GMAIL.some((suffix) => identity.email.endsWith(suffix)) || Boolean(identity.hd);
}

function consumeInvite(store, token) {
  if (typeof token !== "string" || !INVITE_TOKEN.test(token)) return null;
  return store.invites.consume(sha256Hex(token));
}

// The person id when that person exists and no account holds it yet, else null.
async function freePerson(store, personId) {
  if (!personId) return null;
  const [person, holder] = await Promise.all([
    store.get("people", personId),
    store.accounts.getByPersonId(personId),
  ]);
  return person && !holder ? personId : null;
}

async function linkIfFree(store, account, personId) {
  if (account.personId || !(await freePerson(store, personId))) return account;
  try {
    return await store.accounts.linkPerson(account.id, personId);
  } catch (error) {
    if (error?.code === "conflict") return account;
    throw error;
  }
}

// Creates the account. Two tabs signing in at once can race: when the Google sub already exists
// the other tab won and its account is used; when the person was linked meanwhile, `fallback`
// fields are used instead.
async function createAccount(store, identity, fields, fallback = null) {
  const base = {
    googleSub: identity.sub,
    ...profileFields(identity),
    personId: null,
    role: "member",
    status: "pending",
    verifiedVia: null,
    requestNote: null,
  };
  try {
    return await store.accounts.create({ ...base, ...fields });
  } catch (error) {
    if (error?.code !== "conflict") throw error;
    const existing = await store.accounts.findByGoogleSub(identity.sub);
    if (existing) return existing;
    if (!fallback) throw error;
    return store.accounts.create({ ...base, ...fallback });
  }
}

async function activateFromRoster(store, account, identity) {
  if (!googleHostsEmail(identity)) return null;
  const match = await findRosterMatch(store, identity);
  if (!match) return null;
  const holder = await store.accounts.getByPersonId(match.person.id);
  if (holder && holder.id !== account.id) return null;
  try {
    await store.accounts.linkPerson(account.id, match.person.id);
  } catch (error) {
    if (error?.code === "conflict") return null;
    throw error;
  }
  const updated = await store.accounts.update(account.id, {
    status: "active",
    verifiedVia: rosterVia(match),
  });
  return { account: updated, decision: "roster" };
}

// Links an account that an invite has just let in to the invite's person, when it names a free
// one. A code typed after sign-in (handlers/auth.js) gets here once store.invites.redeemCode has
// made the account active.
export async function linkInvitePerson(store, account, invite) {
  const linked = await linkIfFree(store, account, invite.personId);
  return { account: linked, decision: "invite", inviteId: invite.id };
}

// Lets a pending account in with an invite link it has just used up: active with the invite's
// role, and linked to the invite's person when it names a free one.
async function activateWithInvite(store, account, invite) {
  const active = await store.accounts.update(account.id, {
    status: "active",
    role: invite.role,
    verifiedVia: "invite",
  });
  return linkInvitePerson(store, active, invite);
}

async function activateFromInvite(store, account, inviteToken) {
  const invite = await consumeInvite(store, inviteToken);
  return invite ? activateWithInvite(store, account, invite) : null;
}

async function signInExisting(store, existing, identity, inviteToken) {
  if (existing.status === "disabled") return { account: existing, decision: "disabled" };
  const account = await store.accounts.update(existing.id, profileFields(identity));
  if (account.status !== "pending") return { account, decision: "existing" };
  const fromRoster = await activateFromRoster(store, account, identity);
  if (fromRoster) return fromRoster;
  const fromInvite = await activateFromInvite(store, account, inviteToken);
  return fromInvite ?? { account, decision: "pending" };
}

async function signInNew(store, identity, inviteToken) {
  const match = await findRosterMatch(store, identity);
  if (match && googleHostsEmail(identity)) {
    const holder = await store.accounts.getByPersonId(match.person.id);
    if (holder) {
      return {
        account: await createAccount(store, identity, PROFILE_TAKEN),
        decision: "roster_taken",
      };
    }
    const fields = { personId: match.person.id, status: "active", verifiedVia: rosterVia(match) };
    const account = await createAccount(store, identity, fields, PROFILE_TAKEN);
    return { account, decision: account.status === "active" ? "roster" : "roster_taken" };
  }
  const invite = await consumeInvite(store, inviteToken);
  if (invite) {
    const personId = await freePerson(store, invite.personId);
    const fields = { personId, role: invite.role, status: "active", verifiedVia: "invite" };
    const account = await createAccount(store, identity, fields, { ...fields, personId: null });
    return { account, decision: "invite", inviteId: invite.id };
  }
  if (match) {
    return {
      account: await createAccount(store, identity, NOT_HOSTED),
      decision: "roster_unconfirmed",
    };
  }
  return { account: await createAccount(store, identity, {}), decision: "pending" };
}

export async function decideSignIn(store, identity, { inviteToken = null } = {}) {
  const existing = await store.accounts.findByGoogleSub(identity.sub);
  if (existing) return signInExisting(store, existing, identity, inviteToken);
  return signInNew(store, identity, inviteToken);
}
