// Google accounts (admins): GET /admin/accounts?status= and PATCH /admin/accounts/:id to approve,
// disable, promote, link or unlink. Every change is audited. An account can't be put back to
// pending: its next sign-in would check the roster and invites again and could undo that, so
// holding someone back is "disabled".
import { canChangeAccount } from "../access.js";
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
