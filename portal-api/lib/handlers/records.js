// The seven collections: GET /:collection, GET /:collection/:id, POST /:collection,
// PATCH /:collection/:id (optional If-Match: <version>), DELETE /:collection/:id and
// POST /:collection/:id/restore (admins; deletes are soft).
import {
  canChangeVenture,
  canEditRecord,
  canSeeRecord,
  canShowVenture,
  isAdmin,
} from "../access.js";
import { RATE_LIMITS, takeAttempt } from "../auth/rateLimit.js";
import { forbidden, invalid, notFound, versionConflict } from "../http/errors.js";
import { parseIfMatch } from "../http/request.js";
import { newRecordId, recordIdPattern } from "../ids.js";
import { SITE_APPROVAL } from "../schema.js";
import { serializeRecord, viewFor, visibleRecords } from "../serialize.js";
import { validateRecord } from "../validate.js";
import { checkPhotoLinks } from "./photos.js";

// A live record the principal may see. Deleted, hidden and malformed ids are all a 404, so a
// response never tells whether a hidden person exists.
export async function loadVisible(ctx, collection, id) {
  if (!recordIdPattern(collection).test(id)) throw notFound();
  const record = await ctx.store.get(collection, id);
  if (!record || !canSeeRecord(ctx.principal, collection, record)) throw notFound();
  return record;
}

// For fields that link a person outside the record validator (invites, account links).
export async function requireLivePerson(ctx, personId) {
  const person = await ctx.store.get("people", personId);
  if (!person) {
    throw invalid("That person doesn't exist.", { personId: "unknown or deleted record" });
  }
  return person;
}

// Who writes, as the store records it in createdBy and updatedBy: the name and, for a Google
// account, the account and the person it is linked to.
export function authorOf(principal) {
  return {
    actor: principal.actor,
    actorPersonId: principal.actorPersonId ?? null,
    actorAccountId: principal.account?.id ?? null,
  };
}

// The author and, for everyone but admins, who they can see. The store refuses a link to anyone
// else as if they didn't exist, and a change keeps the stored links to them.
export function writer(ctx, view) {
  return { ...authorOf(ctx.principal), seesPerson: view.admin ? undefined : view.seesPerson };
}

// A person's email and NetID are unique among all live people, hidden ones too, so a member who
// sets theirs to a value someone they can't see already has is refused. The refusal reads the
// same as for a value someone they see has, but it still says the value is taken. So a member
// changes these fields only a few times a day, and each refusal goes to the audit log.
const UNIQUE_PEOPLE_FIELDS = ["email", "netid"];

// Counts a member's change of their email or NetID (values: the validated fields they send,
// existing: the record they change, if any) against the daily cap.
export async function limitUniqueChanges(ctx, values, existing = null) {
  if (isAdmin(ctx.principal)) return;
  const changes = UNIQUE_PEOPLE_FIELDS.some(
    (field) => typeof values[field] === "string" && values[field] !== existing?.[field],
  );
  if (!changes) return;
  const key = `unique:${ctx.principal.account?.id ?? ctx.principal.kind}`;
  await takeAttempt(ctx.store, key, RATE_LIMITS.uniqueValuesPerAccount);
}

// True when the member sees all of the loop a new big would close: everyone from that big up to
// their own profile is someone they can see.
async function loopInView(ctx, view, id, bigId) {
  const bigs = new Map((await ctx.store.lineage()).map((node) => [node.id, node.bigId]));
  const walked = new Set();
  let person = bigId ?? null;
  while (person && view.seesPerson(person) && !walked.has(person)) {
    if (person === id) return true;
    walked.add(person);
    person = bigs.get(person) ?? null;
  }
  return false;
}

// The store's refusal of a member's write about a person, as the member gets it. A big that
// would close a loop through someone they can't see is refused without naming the loop, which
// would point at that person. That refusal and an email or NetID already in use go to the
// audit log, so the admins see anyone probing for hidden members.
export async function memberRefusal(ctx, view, { recordId, bigId }, error) {
  if (view.admin) return error;
  const refused = (field, reason) =>
    ctx.audit("record.refused", { collection: "people", recordId, details: { field, reason } });
  const loop = error?.code === "lineage_cycle" && recordId !== null;
  if (loop && !(await loopInView(ctx, view, recordId, bigId))) {
    await refused("bigId", "hidden_loop");
    return invalid("Ask an admin to set that big.", { bigId: "ask an admin" });
  }
  const field = error?.details?.field;
  if (error?.code === "conflict" && UNIQUE_PEOPLE_FIELDS.includes(field)) {
    await refused(field, "already_used");
  }
  return error;
}

// Ventures belong to their founders (canChangeVenture and canShowVenture in access.js). The
// refusals never name a founder: one the writer can't see counts as absent, as everywhere.
const VENTURE_FOUNDERS_ONLY = "Only this venture's founders or an admin can change it.";
const VENTURE_SHOW_FOUNDERS_ONLY =
  "Only a founder can show a venture on entcornell.com. Add yourself as a founder first.";

// A venture's values after a write (values: the validated fields sent; existing: the stored
// venture, or null for a new one) may be on show only when the writer is among its founders.
// The founders kept because the writer can't see them are never the writer, who sees their own
// profile, so the founders sent are enough to judge by.
function checkVentureShow(ctx, values, existing = null) {
  const after = (field) => (Object.hasOwn(values, field) ? values[field] : existing?.[field]);
  if (after("showOnSite") !== true || canShowVenture(ctx.principal, after("founderIds"))) return;
  throw forbidden(VENTURE_SHOW_FOUNDERS_ONLY, { showOnSite: "founders only" });
}

export async function listRecords(ctx) {
  const { collection } = ctx.params;
  const records = await ctx.store.list(collection);
  // The people list holds everyone the view needs.
  const view = collection === "people" ? viewFor(ctx.principal, records) : await ctx.view();
  return { body: { items: visibleRecords(collection, records, view) } };
}

export async function getRecord(ctx) {
  const { collection, id } = ctx.params;
  const record = await loadVisible(ctx, collection, id);
  return { body: { item: serializeRecord(collection, record, await ctx.view()) } };
}

// A member creating a person never sets its email or NetID (admin only): the roster matches
// sign-ins against them. A member's own profile comes from POST /me/profile instead.
// The fields a write changed for the audit log, with siteApproved when a member's change took a
// venture's or a person's approval for entcornell.com away (siteApprovalChange in
// lib/store/records.js), so the log shows that the way it shows an admin approving or
// withdrawing it.
function changedFields(collection, sent, before, after) {
  const changed = Object.keys(sent);
  const reset =
    SITE_APPROVAL.has(collection) && Boolean(before?.siteApprovedAt) && !after.siteApprovedAt;
  return reset && !changed.includes("siteApproved") ? [...changed, "siteApproved"] : changed;
}

export async function createRecord(ctx) {
  const { collection } = ctx.params;
  const values = validateRecord(collection, ctx.body, {
    mode: "create",
    isAdmin: isAdmin(ctx.principal),
  });
  await checkPhotoLinks(ctx, collection, values);
  if (collection === "ventures") checkVentureShow(ctx, values);
  const id = newRecordId(collection);
  const view = await ctx.view();
  const item = await ctx.store.create(collection, { ...values, id }, writer(ctx, view));
  await ctx.audit("record.create", {
    collection,
    recordId: id,
    details: { changed: Object.keys(ctx.body) },
  });
  return { status: 201, body: { item: serializeRecord(collection, item, view) } };
}

// A field a member sets on their own profile is theirs now, so it stops being listed as filled
// from public sources and waiting for confirmation. Others' edits (an admin's) leave the list.
function confirmedByOwner(ctx, collection, existing, values) {
  const own = collection === "people" && ctx.principal.account?.personId === existing.id;
  const pending = existing.enrichedFields ?? [];
  if (!own || pending.length === 0) return values;
  const remaining = pending.filter((field) => !Object.hasOwn(values, field));
  return remaining.length === pending.length ? values : { ...values, enrichedFields: remaining };
}

// Validates and applies a change; shared with PATCH /me/profile. Returns the serialized record.
// The order of the answers: 404 for a record the principal can't see, 403 when they may not
// change it (canEditRecord, then for a venture canChangeVenture), 400 for the body, 403 for a
// venture left on show without the writer among its founders, then the store's checks: 409
// version_conflict, links, and 409 conflict for a value already taken.
//
// A venture's founders are judged on the venture as read here, so for everyone but admins the
// write goes through only if the venture is still at that version: a change in between (say,
// someone claiming it) answers 409 version_conflict, If-Match or not. An If-Match for any version
// but the one read is refused the same way, even one the venture reaches in between.
export async function patchRecord(ctx, collection, id) {
  const existing = await loadVisible(ctx, collection, id);
  if (!canEditRecord(ctx.principal, collection, existing)) {
    throw forbidden(
      collection === "people" ? "You can only edit your own profile." : "You can't edit this.",
    );
  }
  const view = await ctx.view();
  const owned = collection === "ventures" && !view.admin;
  if (owned && !canChangeVenture(ctx.principal, existing, view.seesPerson)) {
    throw forbidden(VENTURE_FOUNDERS_ONLY);
  }
  const sentVersion = parseIfMatch(ctx.request.headers);
  // The founders were judged at existing.version, so that is the version the write is pinned to.
  // An If-Match for any other version (say, the next one, guessed) answers version_conflict.
  const expectedVersion = owned ? existing.version : (sentVersion ?? null);
  const values = validateRecord(collection, ctx.body, {
    mode: "patch",
    isAdmin: isAdmin(ctx.principal),
    ownProfile: collection === "people" && ctx.principal.account?.personId === existing.id,
  });
  await checkPhotoLinks(ctx, collection, values, existing);
  if (owned) checkVentureShow(ctx, values, existing);
  const patch = confirmedByOwner(ctx, collection, existing, values);
  if (collection === "people") await limitUniqueChanges(ctx, values, existing);
  if (owned && sentVersion !== undefined && sentVersion !== existing.version) {
    throw versionConflict();
  }
  // A member's change to a venture's founders, name, other founders or logo, or to their own
  // name, photo or shown email, sends it back to an admin before it shows on entcornell.com
  // again; an admin's never does (siteApproved decides).
  const item = await ctx.store
    .update(collection, id, patch, {
      ...writer(ctx, view),
      expectedVersion,
      resetsSiteApproval: !view.admin && SITE_APPROVAL.has(collection),
    })
    .catch(async (error) => {
      if (collection !== "people") throw error;
      throw await memberRefusal(ctx, view, { recordId: id, bigId: patch.bigId }, error);
    });
  await ctx.audit("record.update", {
    collection,
    recordId: id,
    details: { changed: changedFields(collection, values, existing, item) },
  });
  return serializeRecord(collection, item, view);
}

export async function updateRecord(ctx) {
  const { collection, id } = ctx.params;
  return { body: { item: await patchRecord(ctx, collection, id) } };
}

export async function deleteRecord(ctx) {
  const { collection, id } = ctx.params;
  if (!recordIdPattern(collection).test(id)) throw notFound();
  const view = await ctx.view();
  await ctx.store.softDelete(collection, id, writer(ctx, view));
  await ctx.audit("record.delete", { collection, recordId: id });
  return { body: { ok: true } };
}

export async function restoreRecord(ctx) {
  const { collection, id } = ctx.params;
  if (!recordIdPattern(collection).test(id)) throw notFound();
  const view = await ctx.view();
  const item = await ctx.store.restore(collection, id, writer(ctx, view));
  await ctx.audit("record.restore", { collection, recordId: id });
  return { body: { item: serializeRecord(collection, item, view) } };
}
