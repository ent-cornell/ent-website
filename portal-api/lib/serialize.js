// What leaves the server. Every record, account, invite and session goes through here, so the
// exposure rules live in one place:
//   - deleted records only come back from admin endpoints;
//   - for everyone but admins, the people they can't see (hidden ones, except a member's own
//     profile, and deleted ones) don't exist: no record of theirs, no link to them (a big
//     becomes null, a list loses the id), and no name of theirs as a record's author;
//   - the brother password never sees a membersOnly field, anywhere;
//   - a cardOnly field (a card's note and class order) reaches non-admins only while the card
//     is on the Brothers page, and the member on their own profile;
//   - an account's google sub only reaches admins, its email only itself and admins.
import { SCHEMA, SITE_APPROVAL, isSiteCardShown } from "./schema.js";
import { canChangeVenture, canSeeRecord, isAdmin } from "./access.js";

// What createdBy and updatedBy say when the viewer can't see the person who wrote.
const UNSEEN_AUTHOR = "A member";

const AUTHORS = [
  ["createdBy", "createdByPersonId"],
  ["updatedBy", "updatedByPersonId"],
];

// Who a principal may see among people. Every record a response carries is filtered by it.
// `people` holds the live people, as { id, hidden } at least: store.people.visibility(), or
// the records a handler already loaded. Admins see everyone and need none. A member always
// sees their own profile, even one made after `people` was read.
export function viewFor(principal, people = []) {
  if (isAdmin(principal)) return { principal, admin: true, seesPerson: () => true };
  const seen = new Set(
    people
      .filter((person) => !person.deletedAt && canSeeRecord(principal, "people", person))
      .map((person) => person.id),
  );
  const own = principal.account?.personId ?? null;
  return {
    principal,
    admin: false,
    seesPerson: (id) => seen.has(id) || (own !== null && id === own),
  };
}

// The fields a viewer gets: no membersOnly ones for the brother password, and no links to
// people the viewer can't see (a ref becomes null, a refs list loses the id), inside objects
// too.
function viewFields(fields, record, rules) {
  const out = {};
  for (const [key, value] of Object.entries(record)) {
    const spec = Object.hasOwn(fields, key) ? fields[key] : null;
    if (spec?.membersOnly && rules.stripMembersOnly) continue;
    if (spec?.cardOnly && rules.stripCardOnly) continue;
    out[key] = spec ? viewValue(spec, value, rules) : value;
  }
  return out;
}

function viewValue(spec, value, rules) {
  if (spec.type === "objects" && Array.isArray(value)) {
    return value.map((item) =>
      item !== null && typeof item === "object" ? viewFields(spec.fields, item, rules) : item,
    );
  }
  if (spec.of !== "people") return value;
  if (spec.type === "ref") return value && !rules.seesPerson(value) ? null : value;
  if (spec.type === "refs" && Array.isArray(value)) {
    return value.filter((id) => rules.seesPerson(id));
  }
  return value;
}

// A copy of the record without the fields schema.js marks membersOnly (inside objects too).
export function stripMembersOnly(collection, record, schema = SCHEMA) {
  return viewFields(schema[collection]?.fields ?? {}, record, {
    stripMembersOnly: true,
    seesPerson: () => true,
  });
}

// A record as `view` (from viewFor) may see it. Admins get it whole. Everyone else gets it
// without links to people they can't see, with "A member" for an author they can't see, and
// without the authors' person ids. A view is required, so a response can't skip the filter.
// A venture also carries canEdit: whether this viewer may change it (canChangeVenture), so the
// site shows its Edit button by the API's own rule, hidden founders included, and an admin's
// check of it on entcornell.com: siteApproved and siteApprovedAt. A person carries the same
// check, for their card on the Brothers page. Who checked (siteApprovedBy) only reaches admins.
export function serializeRecord(collection, record, view) {
  if (!record) return null;
  if (typeof view?.seesPerson !== "function") {
    throw new Error("serializeRecord needs a view from viewFor().");
  }
  const approval = SITE_APPROVAL.has(collection)
    ? {
        siteApproved: Boolean(record.siteApprovedAt),
        siteApprovedAt: record.siteApprovedAt ?? null,
      }
    : {};
  const access =
    collection === "ventures"
      ? { ...approval, canEdit: canChangeVenture(view.principal, record, view.seesPerson) }
      : approval;
  if (view.admin) return { ...record, ...access };
  const own = view.principal.account?.personId ?? null;
  const out = viewFields(SCHEMA[collection]?.fields ?? {}, record, {
    stripMembersOnly: view.principal.kind === "password",
    // A card's note and class order: only while the card is public, or on the member's own.
    stripCardOnly:
      collection === "people" && !isSiteCardShown(record) && (own === null || record.id !== own),
    seesPerson: view.seesPerson,
  });
  delete out.siteApprovedBy;
  for (const [name, idKey] of AUTHORS) {
    const personId = out[idKey];
    delete out[idKey];
    if (personId && out[name] != null && !view.seesPerson(personId)) out[name] = UNSEEN_AUTHOR;
  }
  return { ...out, ...access };
}

// The live records of a collection the view's principal may see, ready to send.
export function visibleRecords(collection, records, view) {
  return records
    .filter((record) => !record.deletedAt && canSeeRecord(view.principal, collection, record))
    .map((record) => serializeRecord(collection, record, view));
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
    out.invitePledgeClass = account.invitePledgeClass ?? null;
    out.updatedAt = account.updatedAt ?? null;
  }
  if (admin) out.googleSub = account.googleSub ?? null;
  return out;
}

// Why an invite can't be used, or null when it can.
export function inviteProblem(invite, now) {
  if (!invite) return "unknown";
  if (invite.revokedAt) return "revoked";
  if (new Date(invite.expiresAt).getTime() <= now.getTime()) return "expired";
  return invite.uses >= invite.maxUses ? "used_up" : null;
}

// `valid` (usable right now) is worked out here with the same clock and rules as
// GET /auth/invite, so the admin list and the join page always agree.
export function serializeInvite(invite, now) {
  if (!invite) return null;
  const out = { ...invite, valid: inviteProblem(invite, now) === null };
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
// `view` (from viewFor) is needed when the principal has a profile.
export function sessionView(principal, config, view) {
  const signedIn = principal.kind !== "none";
  return {
    authenticated: signedIn,
    kind: signedIn ? principal.kind : null,
    role: principal.role ?? null,
    status: principal.status ?? null,
    account: serializeAccount(principal.account, principal),
    person: principal.person ? serializeRecord("people", principal.person, view) : null,
    expiresAt: principal.session ? new Date(principal.session.exp * 1000).toISOString() : null,
    features: features(config),
  };
}
