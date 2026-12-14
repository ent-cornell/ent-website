// Picks the account for a verified Google identity. The order follows the SPEC:
//   1. an account already exists for the Google sub: refresh its details;
//   2. the roster knows the email, or the NetID of a @cornell.edu address, and Google hosts
//      that address: an active member linked to that person (pending, when another account
//      already holds the profile);
//   3. a valid invite: an active account with the invite's role, linked to the invite's
//      person; an invite whose person another account holds lets nobody in;
//   4. otherwise a pending account that an admin approves.
// A pending account goes through steps 2 and 3 again at every sign-in, so adding someone to the
// roster or sending them an invite is enough to let them in. Each activation is one store call
// that goes ahead only while the account is still pending, so an admin disabling it meanwhile
// wins and an invite link racing a typed code takes one use. Roster emails and NetIDs are set
// by admins (or by the member on their own profile) and never come from enrichment.
// Returns { account, decision, inviteId?, inviteRefused? }; decision is existing, roster,
// roster_taken, roster_unconfirmed, invite, pending or disabled.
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

const inviteHash = (token) =>
  typeof token === "string" && INVITE_TOKEN.test(token) ? sha256Hex(token) : null;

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

// What a pending account became when another request or an admin changed it first: still in
// (another tab let it in: "existing"), or shut out ("disabled").
async function changedMeanwhile(store, accountId) {
  const account = await store.accounts.get(accountId);
  return { account, decision: account?.status === "disabled" ? "disabled" : "existing" };
}

// The roster lets a pending account in when Google hosts its address and the person it names
// is free: linked and made active in one store call, only while the account is still pending.
async function activateFromRoster(store, account, identity) {
  if (!googleHostsEmail(identity)) return null;
  const match = await findRosterMatch(store, identity);
  if (!match) return null;
  let result;
  try {
    result = await store.accounts.activateFromRoster(account.id, {
      personId: match.person.id,
      verifiedVia: rosterVia(match),
    });
  } catch (error) {
    // Another account linked the person at the same moment.
    if (error?.code === "conflict") return null;
    throw error;
  }
  if (result.status !== "pending") return changedMeanwhile(store, account.id);
  return result.account ? { account: result.account, decision: "roster" } : null;
}

// An invite link lets a pending account in: a use is taken, the account made active with the
// invite's role and linked to the invite's person, all in one store call, only while the
// account is still pending (store.invites.redeemLink, the same as a typed code's redeemCode).
// An invite whose person another account holds lets nobody in; the reason goes to the audit
// log as inviteRefused.
async function activateFromInvite(store, account, inviteToken) {
  const hash = inviteHash(inviteToken);
  if (!hash) return null;
  let result;
  try {
    result = await store.invites.redeemLink(hash, account.id);
  } catch (error) {
    // Another account linked the invite's person at the same moment: as if it held them.
    if (error?.code === "conflict") return { refused: "person_taken" };
    throw error;
  }
  if (result.status !== "pending") return changedMeanwhile(store, account.id);
  if (!result.invite) return result.refused ? { refused: result.refused } : null;
  const active = await store.accounts.get(account.id);
  return { account: active, decision: "invite", inviteId: result.invite.id };
}

// The pending answer, with why an invite that came along didn't let the account in.
function pendingResult(account, decision, fromInvite) {
  return fromInvite?.refused
    ? { account, decision, inviteRefused: fromInvite.refused }
    : { account, decision };
}

// The refresh lands only while the account still has this Google ID: when its member moved it
// to another Google account meanwhile (POST /me/google), this Google account has none now and
// signs in as a first-timer, so it never gets a session for the moved account or writes its
// old email back over the new one.
async function signInExisting(store, existing, identity, inviteToken) {
  if (existing.status === "disabled") return { account: existing, decision: "disabled" };
  let account;
  try {
    account = await store.accounts.update(existing.id, profileFields(identity), {
      expectedGoogleSub: identity.sub,
    });
  } catch (error) {
    if (error?.details?.reason === "google_changed") return signInNew(store, identity, inviteToken);
    throw error;
  }
  if (account.status !== "pending") return { account, decision: "existing" };
  const fromRoster = await activateFromRoster(store, account, identity);
  if (fromRoster) return fromRoster;
  const fromInvite = await activateFromInvite(store, account, inviteToken);
  if (fromInvite?.decision) return fromInvite;
  return pendingResult(account, "pending", fromInvite);
}

// A first sign-in. The roster's match is made active at once; anyone else (someone whose roster
// profile another account holds included) starts as a pending account, which an invite link
// then lets in exactly as it would an existing one.
async function signInNew(store, identity, inviteToken) {
  const match = await findRosterMatch(store, identity);
  if (match && googleHostsEmail(identity)) {
    const holder = await store.accounts.getByPersonId(match.person.id);
    const fields = holder
      ? PROFILE_TAKEN
      : { personId: match.person.id, status: "active", verifiedVia: rosterVia(match) };
    const account = await createAccount(store, identity, fields, PROFILE_TAKEN);
    if (!holder && account.status === "active") return { account, decision: "roster" };
    if (account.status !== "pending") return { account, decision: "roster_taken" };
    // Someone else holds the roster's profile: an invite link that came along still lets the
    // account in, as it would at the next sign-in.
    const fromInvite = await activateFromInvite(store, account, inviteToken);
    if (fromInvite?.decision) return fromInvite;
    return pendingResult(account, "roster_taken", fromInvite);
  }
  const account = await createAccount(store, identity, {});
  // Another tab of the same person created the account first and may have let it in already.
  if (account.status !== "pending") {
    return { account, decision: account.status === "disabled" ? "disabled" : "existing" };
  }
  const fromInvite = await activateFromInvite(store, account, inviteToken);
  if (fromInvite?.decision) return fromInvite;
  if (!match) return pendingResult(account, "pending", fromInvite);
  // On the roster with an address Google doesn't host: pending, with a note for the admins.
  const noted = await store.accounts.update(account.id, { requestNote: NOT_HOSTED.requestNote });
  return pendingResult(noted, "roster_unconfirmed", fromInvite);
}

export async function decideSignIn(store, identity, { inviteToken = null } = {}) {
  const existing = await store.accounts.findByGoogleSub(identity.sub);
  if (existing) return signInExisting(store, existing, identity, inviteToken);
  return signInNew(store, identity, inviteToken);
}
