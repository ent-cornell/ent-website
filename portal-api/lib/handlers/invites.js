// Invite links (admins): POST /admin/invites, GET /admin/invites and
// POST /admin/invites/:id/revoke. The token is shown once; only its SHA-256 is stored.
import { invalid, notFound } from "../http/errors.js";
import { INVITE_ID, newInviteToken, sha256Hex } from "../ids.js";
import { serializeInvite } from "../serialize.js";
import { validateBody } from "../validate.js";
import { requireLivePerson } from "./records.js";

const DAY_MS = 24 * 60 * 60 * 1000;
const MEMBER_INVITE_DAYS = 14;
// An admin invite makes an admin, so it is for one named person, works once and soon expires.
const ADMIN_INVITE_DAYS = 2;

const INVITE_FIELDS = {
  label: { type: "string", max: 80, required: true },
  pledgeClass: { type: "string", max: 40 },
  personId: { type: "ref", of: "people" },
  role: { type: "enum", options: [{ value: "member" }, { value: "admin" }] },
  maxUses: { type: "int", min: 1, max: 500 },
  expiresInDays: { type: "int", min: 1, max: 60 },
};

function checkAdminInvite(values) {
  if (values.role !== "admin") return;
  const fields = {};
  if (!values.personId) fields.personId = "required for an admin invite";
  if ((values.maxUses ?? 1) !== 1) fields.maxUses = "an admin invite works once";
  if ((values.expiresInDays ?? ADMIN_INVITE_DAYS) > ADMIN_INVITE_DAYS) {
    fields.expiresInDays = `an admin invite lasts at most ${ADMIN_INVITE_DAYS} days`;
  }
  if (Object.keys(fields).length > 0) {
    throw invalid(
      `An admin invite is for one person, once, within ${ADMIN_INVITE_DAYS} days.`,
      fields,
    );
  }
}

// POST /admin/invites { label, pledgeClass?, personId?, role?, maxUses?, expiresInDays? }
//   → 201 { invite, token, url }. An admin account's invites are revoked when it stops being
// an admin (see handlers/accounts.js).
export async function createInvite(ctx) {
  const values = validateBody(INVITE_FIELDS, ctx.body);
  checkAdminInvite(values);
  if (values.personId) await requireLivePerson(ctx, values.personId);
  const token = newInviteToken();
  const defaultDays = values.role === "admin" ? ADMIN_INVITE_DAYS : MEMBER_INVITE_DAYS;
  const days = values.expiresInDays ?? defaultDays;
  const invite = await ctx.store.invites.create({
    tokenHash: sha256Hex(token),
    label: values.label,
    pledgeClass: values.pledgeClass,
    personId: values.personId,
    role: values.role ?? "member",
    maxUses: values.maxUses ?? 1,
    expiresAt: new Date(ctx.now().getTime() + days * DAY_MS).toISOString(),
    createdBy: ctx.principal.actor,
    createdByAccountId: ctx.principal.account?.id ?? null,
  });
  await ctx.audit("invite.create", {
    details: { inviteId: invite.id, role: invite.role, maxUses: invite.maxUses },
  });
  return {
    status: 201,
    body: {
      invite: serializeInvite(invite, ctx.now()),
      token,
      url: `${ctx.config.publicUrl}/portal/join?invite=${token}`,
    },
  };
}

// GET /admin/invites: { invites }, newest first, each with `valid` (usable right now).
export async function listInvites(ctx) {
  const invites = await ctx.store.invites.list();
  return { body: { invites: invites.map((invite) => serializeInvite(invite, ctx.now())) } };
}

// POST /admin/invites/:id/revoke → { invite }. Revoking twice keeps the first time; an unknown
// id is the store's not_found, a 404.
export async function revokeInvite(ctx) {
  const { id } = ctx.params;
  if (!INVITE_ID.test(id)) throw notFound();
  const invite = await ctx.store.invites.revoke(id);
  await ctx.audit("invite.revoke", { details: { inviteId: id } });
  return { body: { invite: serializeInvite(invite, ctx.now()) } };
}
