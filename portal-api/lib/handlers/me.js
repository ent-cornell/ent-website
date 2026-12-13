// The signed-in member's own account and profile: GET /me, POST and PATCH /me/profile,
// POST /me/review and PATCH /me/request.
import { isAdmin } from "../access.js";
import { accountPrincipal } from "../auth/principal.js";
import { conflict, forbidden, notFound, signInRequired } from "../http/errors.js";
import { newRecordId } from "../ids.js";
import { serializeAccount, serializeRecord } from "../serialize.js";
import { validateBody, validateRecord } from "../validate.js";
import { patchRecord } from "./records.js";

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

// The pledge class of the invite this session signed in with, when there was one.
async function invitePledgeClass(ctx) {
  const inviteId = ctx.principal.session?.inv;
  if (!inviteId) return null;
  const invites = await ctx.store.invites.list();
  return invites.find((invite) => invite.id === inviteId)?.pledgeClass ?? null;
}

// GET /me: { account, person }; both null for the two shared passwords.
export async function getMe(ctx) {
  const { principal } = ctx;
  return {
    body: {
      account: serializeAccount(principal.account, principal),
      person: serializeRecord("people", principal.person, principal),
    },
  };
}

// POST /me/profile: a member without a profile adds one and is linked to it. It starts as a new
// member of the invite's pledge class unless the body says otherwise, and counts as reviewed:
// the member wrote it.
export async function createProfile(ctx) {
  const account = requireAccount(ctx.principal);
  if (account.personId) throw conflict("You already have a profile.");
  const pledgeClass = await invitePledgeClass(ctx);
  const defaults = { status: "new_member", ...(pledgeClass ? { pledgeClass } : {}) };
  const values = validateRecord(
    "people",
    { ...defaults, ...ctx.body },
    { mode: "create", isAdmin: isAdmin(ctx.principal) },
  );
  const id = newRecordId("people");
  const actor = ctx.principal.actor;
  await ctx.store.create("people", { ...values, id }, { actor });
  const linked = await ctx.store.accounts.linkPerson(account.id, id);
  const person = await ctx.store.people.setReviewed(id, { actor });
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
      person: serializeRecord("people", person, principal),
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
  const person = await ctx.store.people.setReviewed(personId, { actor: ctx.principal.actor });
  await ctx.audit("profile.review", { collection: "people", recordId: personId });
  return { body: { person: serializeRecord("people", person, ctx.principal) } };
}

// PATCH /me/request { note }: a pending account tells the admins who they are.
export async function updateRequest(ctx) {
  const account = requireAccount(ctx.principal);
  if (account.status !== "pending") throw conflict("Your account is already approved.");
  const { note } = validateBody(REQUEST_FIELDS, ctx.body);
  const updated = await ctx.store.accounts.update(account.id, { requestNote: note });
  await ctx.audit("account.request", { collection: "accounts", recordId: account.id });
  return { body: { account: serializeAccount(updated, ctx.principal) } };
}
