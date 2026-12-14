// Google accounts (admins): GET /admin/accounts?status=, PATCH /admin/accounts/:id to approve,
// disable, promote, link or unlink, and POST /admin/accounts/:id/move to move a profile to an
// account from the one that holds it. Every change is audited. An account can't be put back to
// pending: its next sign-in would check the roster and invites again and could undo that, so
// holding someone back is "disabled".
import { canChangeAccount, isAdmin } from "../access.js";
import { conflict, forbidden, invalid, notFound, versionConflict } from "../http/errors.js";
import { parseIfMatch } from "../http/request.js";
import { ACCOUNT_ID } from "../ids.js";
import { serializeAccount } from "../serialize.js";
import { validateBody } from "../validate.js";
import { requireLivePerson } from "./records.js";

const STATUSES = ["pending", "active", "disabled"];
const SETTABLE_STATUSES = ["active", "disabled"];

const ACCOUNT_FIELDS = {
  status: { type: "enum", required: true, options: SETTABLE_STATUSES.map((value) => ({ value })) },
  role: { type: "enum", required: true, options: [{ value: "member" }, { value: "admin" }] },
  personId: { type: "ref", of: "people" },
};

// GET /admin/accounts?status=pending → { accounts }
export async function listAccounts(ctx) {
  const status = ctx.query.get("status") || null;
  if (status && !STATUSES.includes(status)) {
    throw invalid("Filter by pending, active or disabled.", { status: "not one of the options" });
  }
  const accounts = await ctx.store.accounts.list(status ? { status } : {});
  return {
    body: { accounts: accounts.map((account) => serializeAccount(account, ctx.principal)) },
  };
}

// A person this account may be linked to: live, and not held by another account. Checked before
// any write, so a refused link doesn't leave a half-applied change behind.
async function requireLinkable(ctx, target, personId) {
  await requireLivePerson(ctx, personId);
  const holder = await ctx.store.accounts.getByPersonId(personId);
  if (holder && holder.id !== target.id) {
    throw conflict("Another account is linked to that profile.", { personId: "already used" });
  }
}

async function applyChanges(ctx, target, values, expectedVersion) {
  const { personId, ...changes } = values;
  if (personId) await requireLinkable(ctx, target, personId);
  if (personId === null) changes.personId = null;
  // Approving an account an admin vetted by hand records how it was verified.
  if (changes.status === "active" && !target.verifiedVia) changes.verifiedVia = "admin";
  let account = target;
  if (Object.keys(changes).length > 0) {
    account = await ctx.store.accounts.update(target.id, changes, { expectedVersion });
  }
  if (personId && personId !== account.personId) {
    account = await ctx.store.accounts.linkPerson(target.id, personId, { replace: true });
  }
  return account;
}

const isActiveAdmin = (account) => account.role === "admin" && account.status === "active";

// PATCH /admin/accounts/:id { status?, role?, personId? } (optional If-Match: version)
export async function updateAccount(ctx) {
  const { id } = ctx.params;
  if (!ACCOUNT_ID.test(id)) throw notFound();
  const target = await ctx.store.accounts.get(id);
  if (!target) throw notFound();
  const values = validateBody(ACCOUNT_FIELDS, ctx.body, { mode: "patch" });
  if (!canChangeAccount(ctx.principal, target, values)) {
    throw forbidden("You can't remove your own admin role or disable your own account.");
  }
  const expectedVersion = parseIfMatch(ctx.request.headers);
  if (expectedVersion !== undefined && expectedVersion !== target.version) {
    throw versionConflict();
  }
  const account = await applyChanges(ctx, target, values, expectedVersion);
  // An admin who is demoted or disabled takes back the invites they left open.
  const lostAdmin = isActiveAdmin(target) && !isActiveAdmin(account);
  const revokedInvites = lostAdmin ? await ctx.store.invites.revokeCreatedBy(account.id) : 0;
  await ctx.audit("account.update", {
    collection: "accounts",
    recordId: id,
    details: {
      changed: Object.keys(values),
      status: values.status ?? null,
      role: values.role ?? null,
      revokedInvites,
    },
  });
  return { body: { account: serializeAccount(account, ctx.principal) } };
}

const MOVE_FIELDS = {
  fromAccountId: { type: "string", required: true, max: 20 },
  personId: { type: "ref", of: "people", required: true },
};

// The answer to each refusal of store.accounts.moveProfile.
function moveRefusal(error) {
  const reason = error?.details?.reason;
  if (reason === "moved") {
    return conflict("That profile isn't on that account anymore. Reload and try again.", {
      personId: "moved",
    });
  }
  if (reason === "already_linked") {
    return conflict("This account already has a profile.", { personId: "already linked" });
  }
  if (reason === "not_active") {
    return conflict("Turn this account back on before moving a profile to it.");
  }
  if (reason === "same_account") {
    return invalid("Pick another account to move the profile from.", {
      fromAccountId: "same account",
    });
  }
  return null;
}

// POST /admin/accounts/:id/move { fromAccountId, personId }: for a member who lost the Google
// account they signed in with and signed in with a new one (:id, pending or active with no
// profile). The profile `personId` moves to it from `fromAccountId`, which must still hold it,
// and that account is unlinked and disabled, all in one store call
// (store.accounts.moveProfile), so the lost Google account can't sign in to the profile again.
// An admin account can't move away the profile it signs in with, since that disables it. An
// admin account whose profile moves loses its open invites, as when it stops being an admin;
// its role stays with it, so promote the new account again if it should be one. Audited as
// account.move.
export async function moveProfile(ctx) {
  const { id } = ctx.params;
  if (!ACCOUNT_ID.test(id)) throw notFound();
  const { fromAccountId, personId } = validateBody(MOVE_FIELDS, ctx.body);
  if (!ACCOUNT_ID.test(fromAccountId)) {
    throw invalid("Pick the account that holds the profile.", { fromAccountId: "not a valid id" });
  }
  const self = ctx.principal.kind === "account" && ctx.principal.account?.id === fromAccountId;
  if (!isAdmin(ctx.principal) || self) {
    throw forbidden(
      "You can't move away the profile you sign in with: that disables your account.",
    );
  }
  const previous = await ctx.store.accounts.get(fromAccountId);
  if (!previous) throw notFound();
  let moved;
  try {
    moved = await ctx.store.accounts.moveProfile({ fromAccountId, toAccountId: id, personId });
  } catch (error) {
    throw moveRefusal(error) ?? error;
  }
  const revokedInvites = isActiveAdmin(previous)
    ? await ctx.store.invites.revokeCreatedBy(fromAccountId)
    : 0;
  await ctx.audit("account.move", {
    collection: "accounts",
    recordId: id,
    details: { fromAccountId, personId, revokedInvites },
  });
  return {
    body: {
      from: serializeAccount(moved.from, ctx.principal),
      to: serializeAccount(moved.to, ctx.principal),
    },
  };
}
