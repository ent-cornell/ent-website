// What leaves the server. Every record, account, invite and session goes through here, so the
// exposure rules live in one place:
//   - deleted records only come back from admin endpoints;
//   - hidden people only reach admins (and the member the profile belongs to);
//   - the brother password never sees a membersOnly field, anywhere;
//   - an account's google sub only reaches admins, its email only itself and admins.
import { SCHEMA } from "./schema.js";
import { canSeeRecord, isAdmin } from "./access.js";

function hasMembersOnly(fields) {
  return Object.values(fields).some(
    (spec) => spec.membersOnly || (spec.type === "objects" && hasMembersOnly(spec.fields)),
  );
}

function stripFields(fields, record) {
  const out = {};
  for (const [key, value] of Object.entries(record)) {
    const spec = Object.hasOwn(fields, key) ? fields[key] : null;
    if (spec?.membersOnly) continue;
    const nested = spec?.type === "objects" && Array.isArray(value) && hasMembersOnly(spec.fields);
    out[key] = nested ? value.map((item) => stripFields(spec.fields, item)) : value;
  }
  return out;
}

// A copy of the record without the fields schema.js marks membersOnly (inside objects too).
export function stripMembersOnly(collection, record, schema = SCHEMA) {
  return stripFields(schema[collection]?.fields ?? {}, record);
}

export function serializeRecord(collection, record, principal) {
  if (!record) return null;
  return principal.kind === "password" ? stripMembersOnly(collection, record) : { ...record };
}

// The live records of a collection this principal may see, ready to send.
export function visibleRecords(collection, records, principal) {
  return records
    .filter((record) => !record.deletedAt && canSeeRecord(principal, collection, record))
    .map((record) => serializeRecord(collection, record, principal));
}

export function serializeAccount(account, principal) {
  if (!account) return null;
  const admin = isAdmin(principal);
  const self = principal.kind === "account" && principal.account?.id === account.id;
  const out = {
    id: account.id,
    name: account.name ?? null,
    pictureUrl: account.pictureUrl ?? null,
    personId: account.personId ?? null,
    role: account.role,
    status: account.status,
    verifiedVia: account.verifiedVia ?? null,
    createdAt: account.createdAt ?? null,
    lastLoginAt: account.lastLoginAt ?? null,
    version: account.version ?? null,
  };
  if (self || admin) {
    out.email = account.email ?? null;
    out.emailVerified = Boolean(account.emailVerified);
    out.requestNote = account.requestNote ?? null;
    out.updatedAt = account.updatedAt ?? null;
  }
  if (admin) out.googleSub = account.googleSub ?? null;
  return out;
}

function inviteIsUsable(invite, now) {
  return (
    !invite.revokedAt &&
    new Date(invite.expiresAt).getTime() > now.getTime() &&
    invite.uses < invite.maxUses
  );
}

// Why an invite can't be used, or null when it can.
export function inviteProblem(invite, now) {
  if (!invite) return "unknown";
  if (invite.revokedAt) return "revoked";
  if (new Date(invite.expiresAt).getTime() <= now.getTime()) return "expired";
  return invite.uses >= invite.maxUses ? "used_up" : null;
}

export function serializeInvite(invite, now) {
  if (!invite) return null;
  const out = { ...invite, active: inviteIsUsable(invite, now) };
  delete out.tokenHash;
  return out;
}

export function features(config) {
  return {
    google: Boolean(config.googleClientId),
    googleClientId: config.googleClientId || null,
  };
}

// The session as GET /auth/session reports it (and the sign-in endpoints return).
//   kind   password | account | admin (null when signed out)
//   role   reader (brother password) | member | admin
//   status pending | active (accounts); always active for the two passwords
export function sessionView(principal, config) {
  const signedIn = principal.kind !== "none";
  return {
    authenticated: signedIn,
    kind: signedIn ? principal.kind : null,
    role: principal.role ?? null,
    status: principal.status ?? null,
    account: serializeAccount(principal.account, principal),
    person: serializeRecord("people", principal.person, principal),
    expiresAt: principal.session ? new Date(principal.session.exp * 1000).toISOString() : null,
    features: features(config),
  };
}
