// The seven collections: GET /:collection, GET /:collection/:id, POST /:collection,
// PATCH /:collection/:id (optional If-Match: <version>), DELETE /:collection/:id and
// POST /:collection/:id/restore (admins; deletes are soft).
import { canEditRecord, canSeeRecord, isAdmin } from "../access.js";
import { forbidden, invalid, notFound } from "../http/errors.js";
import { parseIfMatch } from "../http/request.js";
import { newRecordId, recordIdPattern } from "../ids.js";
import { serializeRecord, viewFor, visibleRecords } from "../serialize.js";
import { validateRecord } from "../validate.js";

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

// Who writes, for the store: the name and person stored as createdBy and updatedBy and, for
// everyone but admins, who they can see. The store refuses a link to anyone else as if they
// didn't exist, and a change keeps the stored links to them.
export function writer(ctx, view) {
  return {
    actor: ctx.principal.actor,
    actorPersonId: ctx.principal.actorPersonId ?? null,
    seesPerson: view.admin ? undefined : view.seesPerson,
  };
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
export async function createRecord(ctx) {
  const { collection } = ctx.params;
  const values = validateRecord(collection, ctx.body, {
    mode: "create",
    isAdmin: isAdmin(ctx.principal),
  });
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
export async function patchRecord(ctx, collection, id) {
  const existing = await loadVisible(ctx, collection, id);
  if (!canEditRecord(ctx.principal, collection, existing)) {
    throw forbidden(
      collection === "people" ? "You can only edit your own profile." : "You can't edit this.",
    );
  }
  const expectedVersion = parseIfMatch(ctx.request.headers);
  const values = validateRecord(collection, ctx.body, {
    mode: "patch",
    isAdmin: isAdmin(ctx.principal),
    ownProfile: collection === "people" && ctx.principal.account?.personId === existing.id,
  });
  const patch = confirmedByOwner(ctx, collection, existing, values);
  const view = await ctx.view();
  const item = await ctx.store.update(collection, id, patch, {
    ...writer(ctx, view),
    expectedVersion,
  });
  await ctx.audit("record.update", {
    collection,
    recordId: id,
    details: { changed: Object.keys(values) },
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
