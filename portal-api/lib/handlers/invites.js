// Invite links (admins): POST /admin/invites, GET /admin/invites and
// POST /admin/invites/:id/revoke. The token is shown once; only its SHA-256 is stored.
import { notFound } from "../http/errors.js";
import { INVITE_ID, newInviteToken, sha256Hex } from "../ids.js";
import { serializeInvite } from "../serialize.js";
import { validateBody } from "../validate.js";
import { requireLivePerson } from "./records.js";

const DAY_MS = 24 * 60 * 60 * 1000;

const INVITE_FIELDS = {
  label: { type: "string", max: 80, required: true },
  pledgeClass: { type: "string", max: 40 },
  personId: { type: "ref", of: "people" },
  role: { type: "enum", options: [{ value: "member" }, { value: "admin" }] },
  maxUses: { type: "int", min: 1, max: 500 },
  expiresInDays: { type: "int", min: 1, max: 60 },
};

// POST /admin/invites { label, pledgeClass?, personId?, role?, maxUses?, expiresInDays? }
//   → 201 { invite, token, url }
export async function createInvite(ctx) {
  const values = validateBody(INVITE_FIELDS, ctx.body);
  if (values.personId) await requireLivePerson(ctx, values.personId);
  const token = newInviteToken();
  const days = values.expiresInDays ?? 14;
  const invite = await ctx.store.invites.create({
    tokenHash: sha256Hex(token),
    label: values.label,
    pledgeClass: values.pledgeClass,
    personId: values.personId,
    role: values.role ?? "member",
    maxUses: values.maxUses ?? 1,
    expiresAt: new Date(ctx.now().getTime() + days * DAY_MS).toISOString(),
    createdBy: ctx.principal.actor,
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

// GET /admin/invites: { invites }, each with `active` (usable right now).
export async function listInvites(ctx) {
  const invites = await ctx.store.invites.list();
  return { body: { invites: invites.map((invite) => serializeInvite(invite, ctx.now())) } };
}

// POST /admin/invites/:id/revoke → { invite }
export async function revokeInvite(ctx) {
  const { id } = ctx.params;
  if (!INVITE_ID.test(id)) throw notFound();
  const existing = (await ctx.store.invites.list()).find((invite) => invite.id === id);
  if (!existing) throw notFound();
  const revoked = await ctx.store.invites.revoke(id);
  const invite = revoked ?? { ...existing, revokedAt: ctx.now().toISOString() };
  await ctx.audit("invite.revoke", { details: { inviteId: id } });
  return { body: { invite: serializeInvite(invite, ctx.now()) } };
}
