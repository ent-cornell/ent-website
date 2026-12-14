// The signed-in member's own account and profile: GET /me, POST and PATCH /me/profile,
// POST /me/review and PATCH /me/request.
import { isAdmin } from "../access.js";
import { accountPrincipal } from "../auth/principal.js";
import { RATE_LIMITS, takeAttempt } from "../auth/rateLimit.js";
import { conflict, forbidden, notFound, signInRequired } from "../http/errors.js";
import { newRecordId } from "../ids.js";
import { serializeAccount, serializeRecord } from "../serialize.js";
import { validateBody, validateRecord } from "../validate.js";
import { checkPhotoLinks } from "./photos.js";
import { limitUniqueChanges, memberRefusal, patchRecord, writer } from "./records.js";

const REQUEST_FIELDS = { note: { type: "text", max: 500 } };

function requireAccount(principal) {
  if (principal.kind === "account") return principal.account;
  if (principal.kind === "password") throw signInRequired();
  throw forbidden("Sign in with Google to have a profile.");
}

function requireProfile(principal) {
  const account = requireAccount(principal);
  if (!account.personId || !principal.person) throw notFound("You don't have a profile yet.");
  return account.personId;
}

// The pledge class of the invite the account came in with: kept on the account when the link
// or code is redeemed, or, for accounts redeemed before that, the invite this session signed
// in with.
async function invitePledgeClass(ctx) {
  const kept = ctx.principal.account?.invitePledgeClass;
  if (kept) return kept;
  const inviteId = ctx.principal.session?.inv;
  if (!inviteId) return null;
  const invites = await ctx.store.invites.list();
  return invites.find((invite) => invite.id === inviteId)?.pledgeClass ?? null;
}

// GET /me: { account, person }; both null for the two shared passwords.
export async function getMe(ctx) {
  const { principal } = ctx;
  const view = principal.person ? await ctx.view() : null;
  return {
    body: {
      account: serializeAccount(principal.account, principal),
      person: serializeRecord("people", principal.person, view),
    },
  };
}

// The store's refusal when the account got a profile meanwhile (another tab saved first).
function profileTaken(error) {
  if (error?.code === "conflict" && error.details?.reason === "already_linked") {
    return conflict("You already have a profile.");
  }
  return error;
}

// POST /me/profile: a member without a profile adds one and is linked to it. It starts as a new
// member of the invite's pledge class unless the body names another class (an empty one, as the
// site's form sends when nothing was typed, keeps the invite's), and counts as reviewed:
// the member wrote it. Creating, linking and the review are one store call, so two saves at
// once give one profile and a 409.
export async function createProfile(ctx) {
  const account = requireAccount(ctx.principal);
  if (account.personId) throw conflict("You already have a profile.");
  const pledgeClass = await invitePledgeClass(ctx);
  const defaults = { status: "new_member", ...(pledgeClass ? { pledgeClass } : {}) };
  const body = { ...ctx.body };
  const given = body.pledgeClass;
  if (pledgeClass && (given == null || (typeof given === "string" && !given.trim()))) {
    delete body.pledgeClass;
  }
  const values = validateRecord(
    "people",
    { ...defaults, ...body },
    { mode: "create", isAdmin: isAdmin(ctx.principal), ownProfile: true },
  );
  await checkPhotoLinks(ctx, "people", values);
  await limitUniqueChanges(ctx, values);
  const id = newRecordId("people");
  // The member wrote it: the new person is its author.
  const view = await ctx.view();
  const options = { ...writer(ctx, view), actorPersonId: id };
  const { account: linked, person } = await ctx.store.accounts
    .createProfile(account.id, { ...values, id }, options)
    .catch(async (error) => {
      throw profileTaken(await memberRefusal(ctx, view, { recordId: null }, error));
    });
  await ctx.audit("profile.create", {
    collection: "people",
    recordId: id,
    details: { changed: Object.keys(ctx.body) },
  });
  const principal = accountPrincipal(linked, person, ctx.principal.session);
  return {
    status: 201,
    body: {
      account: serializeAccount(linked, principal),
      person: serializeRecord("people", person, await ctx.view(principal)),
    },
  };
}

// PATCH /me/profile: the same rules as PATCH /people/:id on the member's own profile.
export async function updateProfile(ctx) {
  const personId = requireProfile(ctx.principal);
  return { body: { person: await patchRecord(ctx, "people", personId) } };
}

// POST /me/review: the member confirms their profile, including anything filled in from public
// sources, which stops being marked as unconfirmed.
export async function reviewProfile(ctx) {
  const personId = requireProfile(ctx.principal);
  const view = await ctx.view();
  const person = await ctx.store.people.setReviewed(personId, writer(ctx, view));
  await ctx.audit("profile.review", { collection: "people", recordId: personId });
  return { body: { person: serializeRecord("people", person, view) } };
}

// PATCH /me/request { note }: a pending account tells the admins who they are. Resending the
// same note changes and logs nothing; a new note counts against a daily limit, since anyone
// with a Google account can be pending.
export async function updateRequest(ctx) {
  const account = requireAccount(ctx.principal);
  if (account.status !== "pending") throw conflict("Your account is already approved.");
  const { note } = validateBody(REQUEST_FIELDS, ctx.body);
  if (note === (account.requestNote ?? null)) {
    return { body: { account: serializeAccount(account, ctx.principal) } };
  }
  await takeAttempt(ctx.store, `request:${account.id}`, RATE_LIMITS.requestNotesPerAccount);
  const updated = await ctx.store.accounts.update(account.id, { requestNote: note });
  await ctx.audit("account.request", { collection: "accounts", recordId: account.id });
  return { body: { account: serializeAccount(updated, ctx.principal) } };
}
