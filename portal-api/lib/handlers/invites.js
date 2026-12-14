// Invite links and codes (admins): POST /admin/invites, GET /admin/invites and
// POST /admin/invites/:id/revoke. The token and, for a member invite, the code are shown once;
// only the token's SHA-256 and the code's keyed hash (lib/auth/inviteCode.js) are stored.
import { inviteCodeHash, newInviteCode } from "../auth/inviteCode.js";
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

// Two codes made at once can be the same (1 in 2^40); the store refuses the second, and a new
// code is drawn.
const CODE_TRIES = 5;

const codeTaken = (error) => error?.code === "conflict" && error.details?.field === "codeHash";

async function createWithCode(ctx, fields) {
  for (let attempt = 1; ; attempt += 1) {
    const code = newInviteCode();
    try {
      const codeHash = inviteCodeHash(ctx.config.sessionSecret, code);
      return { invite: await ctx.store.invites.create({ ...fields, codeHash }), code };
    } catch (error) {
      if (!codeTaken(error) || attempt >= CODE_TRIES) throw error;
    }
  }
}

// POST /admin/invites { label, pledgeClass?, personId?, role?, maxUses?, expiresInDays? }
//   → 201 { invite, token, url, code }. A member invite also gets a code ("XXXX-XXXX") that a
// pending Google account can type (POST /auth/code); an admin invite has none, so code is null.
// An admin account's invites are revoked when it stops being an admin (see
// handlers/accounts.js).
export async function createInvite(ctx) {
  const values = validateBody(INVITE_FIELDS, ctx.body);
  checkAdminInvite(values);
  if (values.personId) await requireLivePerson(ctx, values.personId);
  const token = newInviteToken();
  const role = values.role ?? "member";
  const defaultDays = role === "admin" ? ADMIN_INVITE_DAYS : MEMBER_INVITE_DAYS;
  const days = values.expiresInDays ?? defaultDays;
  const fields = {
    tokenHash: sha256Hex(token),
    label: values.label,
    pledgeClass: values.pledgeClass,
    personId: values.personId,
    role,
    maxUses: values.maxUses ?? 1,
    expiresAt: new Date(ctx.now().getTime() + days * DAY_MS).toISOString(),
    createdBy: ctx.principal.actor,
    createdByAccountId: ctx.principal.account?.id ?? null,
  };
  const { invite, code } =
    role === "member"
      ? await createWithCode(ctx, fields)
      : { invite: await ctx.store.invites.create(fields), code: null };
  await ctx.audit("invite.create", {
    details: { inviteId: invite.id, role: invite.role, maxUses: invite.maxUses },
  });
  return {
    status: 201,
    body: {
      invite: serializeInvite(invite, ctx.now()),
      token,
      url: `${ctx.config.publicUrl}/portal/join#invite=${token}`,
      code,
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
