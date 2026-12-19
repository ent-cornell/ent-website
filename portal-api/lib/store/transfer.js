// Bulk import (an export file, a seed, an enrichment batch) and export. An import is one
// transaction: any problem rolls everything back and comes out as StoreError "invalid",
// whose details name the collection, record id and field, never a value. A record deleted in
// the database is left alone, whatever the file says: it is counted as skipped, and an admin
// restores it on purpose if it should come back.
import { COLLECTIONS, LIMITS, SITE_APPROVAL } from "../schema.js";
import { StoreError, invalid, toStoreError } from "./errors.js";
import {
  authorColumns,
  checkRefs,
  prepareWrite,
  readMany,
  siteApprovalColumns,
  transactionTime,
  writeJoins,
} from "./records.js";
import { insertRow, isPlainObject, iso, optionalString, toDate, updateRow } from "./sql.js";
import { DEFS, ident } from "./tables.js";

// Referenced collections first. People's bigs are set in a second pass, once every person
// in the file exists, so a big may appear anywhere in the list.
export const IMPORT_ORDER = [
  "classes",
  "people",
  "contacts",
  "ventures",
  "interactions",
  "competitions",
  "resources",
];

// System fields an export carries. Kept: deletedAt (restoring a backup restores its deletions
// too) and, for new records only, when a record was created and by whom (createdBy, and
// createdByPersonId with it, so a restored record still hides the name of an author the
// viewer can't see) and people's reviewedAt, so an old file never undoes a newer review.
// Skipped: what the database owns (updatedAt, updatedBy and its person, version) or derives
// (claimed). The import's own changes are the importer's, as any write's: their name and, for
// a Google account, the account and its person (authorColumns in records.js).
const KEPT_DATES = { deletedAt: "deleted_at", reviewedAt: "reviewed_at", createdAt: "created_at" };
const KEPT_AUTHORS = { createdBy: "created_by", createdByPersonId: "created_by_person_id" };
const SKIPPED = new Set(["updatedAt", "updatedBy", "updatedByPersonId", "version", "claimed"]);
// An admin's check of a venture or a person on entcornell.com, kept on new and existing records
// alike, so restoring a backup restores it: siteApprovedAt, with siteApprovedBy naming who
// checked. A record that carries siteApproved instead is checked (or not) now, by whoever
// imports.
const KEPT_APPROVAL = new Set(["siteApprovedAt", "siteApprovedBy"]);
export const INSERT_ONLY = new Set(["createdAt", "createdBy", "createdByPersonId", "reviewedAt"]);

// The test suite's in-memory store reuses importError and planImport, so both stores refuse
// the same files with the same details.
export function importError(error, collection, id) {
  const mapped = toStoreError(error);
  if (!(mapped instanceof StoreError)) return mapped;
  // A reason the error carries wins (a venture name already listed), else its code.
  const reason = mapped.details.reason ?? (mapped.code === "invalid" ? "invalid" : mapped.code);
  return new StoreError(
    "invalid",
    `Import stopped at ${collection} ${id ?? "?"}: ${mapped.message}`,
    {
      ...mapped.details,
      collection,
      id: id ?? null,
      reason,
    },
  );
}

async function guarded(collection, id, work) {
  try {
    return await work();
  } catch (error) {
    throw importError(error, collection, id);
  }
}

// Only people have reviewedAt; on other collections it is an unknown field.
function systemKey(def, key) {
  if (SKIPPED.has(key) && (key !== "claimed" || def.collection === "people")) return "skip";
  if (key === "reviewedAt" && def.collection !== "people") return null;
  if (KEPT_APPROVAL.has(key)) return SITE_APPROVAL.has(def.collection) ? "keep" : null;
  if (Object.hasOwn(KEPT_DATES, key) || Object.hasOwn(KEPT_AUTHORS, key)) return "keep";
  return null;
}

// createdBy is a name, createdByPersonId a person's id; either may be null.
function authorColumn(key, value) {
  const text = optionalString(value);
  const isId = key !== "createdByPersonId" || text === null || DEFS.people.idPattern.test(text);
  if (text === undefined || !isId) {
    throw invalid(`${key} has the wrong type.`, { field: key, reason: "type" });
  }
  return { key, column: KEPT_AUTHORS[key], type: "text", value: text };
}

// The check a file records: siteApprovedAt (a time, or null for none) and who checked.
function fileApproval(system) {
  const at = system.siteApprovedAt === null ? null : toDate(system.siteApprovedAt);
  if (at === undefined) {
    throw invalid("siteApprovedAt is a date.", { field: "siteApprovedAt", reason: "type" });
  }
  const by = optionalString(system.siteApprovedBy);
  if (by === undefined) {
    throw invalid("siteApprovedBy has the wrong type.", {
      field: "siteApprovedBy",
      reason: "type",
    });
  }
  return siteApprovalColumns(at !== null, { actor: by }, at);
}

// The author's person only comes with the author's name: alone, it would hide the importer's.
// So does who checked a venture with the time it was checked.
function systemColumns(system) {
  const columns = Object.hasOwn(system, "siteApprovedAt") ? fileApproval(system) : [];
  for (const [key, value] of Object.entries(system)) {
    if (KEPT_APPROVAL.has(key)) continue;
    if (key === "createdByPersonId" && !Object.hasOwn(system, "createdBy")) continue;
    if (Object.hasOwn(KEPT_AUTHORS, key)) {
      columns.push(authorColumn(key, value));
      continue;
    }
    const date = value === null ? null : toDate(value);
    if (date === undefined) throw invalid(`${key} is a date.`, { field: key, reason: "type" });
    columns.push({ key, column: KEPT_DATES[key], type: "timestamptz", value: date });
  }
  return columns;
}

// A check the file records as current (no later updatedAt in the file, or none at all) stays
// current after the import, whose write gives the record a new updatedAt: its time moves up to
// the import's, so the Admin page doesn't list every restored venture as changed since an
// admin checked it. One the file shows changed since the check keeps its time.
function approvalCurrent(record, system) {
  const at = system.find((column) => column.key === "siteApprovedAt")?.value;
  if (!at) return false;
  const updated = toDate(record.updatedAt);
  return !(updated && updated.getTime() > at.getTime());
}

// The system columns an import writes for `row` at `time` (approvalCurrent).
export function importedSystem(row, time) {
  if (!row.approvalCurrent) return row.system;
  const now = new Date(time);
  return row.system.map((column) =>
    column.key === "siteApprovedAt" && column.value.getTime() < now.getTime()
      ? { ...column, value: now }
      : column,
  );
}

// Checks one record's shape before anything is written, so a bad file fails fast.
function planRecord(def, record, seen) {
  if (!isPlainObject(record)) throw invalid("A record is an object.", { reason: "shape" });
  const { id } = record;
  if (typeof id !== "string" || !def.idPattern.test(id)) {
    throw invalid("The record id has the wrong format.", { field: "id", reason: "bad_id" });
  }
  if (seen.has(id)) throw invalid("The id appears twice.", { field: "id", reason: "duplicate_id" });
  seen.add(id);
  const fields = {};
  const system = {};
  for (const [key, value] of Object.entries(record)) {
    const kind = key === "id" ? "skip" : systemKey(def, key);
    if (kind === "keep") system[key] = value;
    else if (kind === null) fields[key] = value;
  }
  const write = prepareWrite(def, fields);
  // The big goes in the second pass; its id is checked there.
  const big = write.columns.find((column) => column.column === "big_id");
  const systemWritten = systemColumns(system);
  return {
    id,
    fields,
    system: systemWritten,
    approvalCurrent: approvalCurrent(record, systemWritten),
    columns: write.columns.filter((column) => column !== big),
    joins: write.joins,
    // siteApproved, when the file sends it and no siteApprovedAt (which wins).
    siteApproved: Object.hasOwn(system, "siteApprovedAt") ? undefined : write.siteApproved,
    refs: write.refs.filter((ref) => ref.field !== "bigId").map((ref) => ({ ...ref, id })),
    bigId: big ? big.value : undefined,
  };
}

export function planImport(collections) {
  if (!isPlainObject(collections)) {
    throw invalid("Expected { people: [...], ventures: [...], ... }.", { reason: "shape" });
  }
  const unknown = Object.keys(collections).filter((name) => !COLLECTIONS.includes(name));
  if (unknown.length > 0) {
    throw invalid("Unknown collections.", { reason: "unknown_collection", collections: unknown });
  }
  const plan = {};
  for (const collection of IMPORT_ORDER) {
    const records = collections[collection] ?? [];
    if (!Array.isArray(records)) throw invalid(`${collection} is not a list.`, { collection });
    if (records.length > LIMITS.maxRecordsPerCollection) {
      throw invalid(`Too many ${collection}.`, { collection, reason: "too_many" });
    }
    const seen = new Set();
    plan[collection] = records.map((record) => {
      const id = isPlainObject(record) && typeof record.id === "string" ? record.id : null;
      try {
        return planRecord(DEFS[collection], record, seen);
      } catch (error) {
        throw importError(error, collection, id);
      }
    });
  }
  return plan;
}

// id → true when that record is deleted, false when it is live; absent ids are new.
async function existingIds(db, def, ids) {
  const { rows } = await db.query(
    `select id, deleted_at is not null as deleted from ${ident(def.table)}
     where id = any($1::text[])`,
    [ids],
  );
  return new Map(rows.map((row) => [row.id, row.deleted]));
}

// Present keys are written; on an existing record the absent ones stay as they are, so an
// enrichment batch can carry just the fields it fills in. A new record without a createdBy in
// the file was created by the importer, and a venture the file sends siteApproved for is
// checked (or not) by the importer.
async function writeRow(db, def, row, { exists, author }) {
  const needsTime = row.siteApproved !== undefined || row.approvalCurrent;
  const time = needsTime ? await transactionTime(db) : null;
  const approval =
    row.siteApproved === undefined ? [] : siteApprovalColumns(row.siteApproved, author, time);
  const written = importedSystem(row, time);
  if (exists) {
    const system = written.filter((column) => !INSERT_ONLY.has(column.key));
    const columns = [
      ...authorColumns(author, { created: false }),
      ...system,
      ...row.columns,
      ...approval,
    ];
    await updateRow(db, def.table, row.id, columns);
    return;
  }
  // A new record needs its required fields.
  prepareWrite(def, row.fields, { requireAll: true });
  const fromFile = row.system.some((column) => column.key === "createdBy");
  await insertRow(db, def.table, [
    { column: "id", type: "text", value: row.id },
    ...authorColumns(author, { created: !fromFile }),
    ...written,
    ...row.columns,
    ...approval,
  ]);
}

// Returns the counts and the rows it wrote (the ones not deleted in the database).
async function importCollection(db, def, rows, author) {
  const existing = await existingIds(
    db,
    def,
    rows.map((row) => row.id),
  );
  const written = rows.filter((row) => existing.get(row.id) !== true);
  for (const row of written) {
    await guarded(def.collection, row.id, () =>
      writeRow(db, def, row, { exists: existing.has(row.id), author }),
    );
  }
  // A backup may link to records it also marks deleted, so deleted targets are fine here.
  const refs = written.flatMap((row) => row.refs);
  await checkRefs(db, refs, { allowDeleted: true }).catch((error) => {
    throw importError(error, def.collection, error.details?.id);
  });
  for (const row of written) await writeJoins(db, row.id, row.joins, { replace: true });
  const inserted = written.filter((row) => !existing.has(row.id)).length;
  const counts = {
    inserted,
    updated: written.length - inserted,
    skipped: rows.length - written.length,
  };
  return { counts, written };
}

async function importBigs(db, rows) {
  const moves = rows.filter((row) => row.bigId !== undefined);
  if (moves.length === 0) return;
  const refs = moves
    .filter((row) => row.bigId !== null)
    .map((row) => ({ field: "bigId", of: "people", ids: [row.bigId], id: row.id }));
  await checkRefs(db, refs, { allowDeleted: true }).catch((error) => {
    throw importError(error, "people", error.details?.id);
  });
  // Unhook every big that changes before setting the new ones, so the file's order cannot
  // make a passing loop out of a big that is about to move. Unchanged bigs are not touched.
  await db.query(
    `update people p set big_id = null
     from unnest($1::text[], $2::text[]) as x (id, big_id)
     where p.id = x.id and p.big_id is not null and p.big_id is distinct from x.big_id`,
    [moves.map((row) => row.id), moves.map((row) => row.bigId)],
  );
  for (const row of moves.filter((move) => move.bigId !== null)) {
    await guarded("people", row.id, () =>
      db.query("update people set big_id = $2 where id = $1 and big_id is distinct from $2", [
        row.id,
        row.bigId,
      ]),
    );
  }
}

export function transferMethods(ctx) {
  // Upserts by id in dependency order. Accepts what exportAll produces, so an export can be
  // imported back; refuses unknown collections and fields. author: { actor, actorPersonId,
  // actorAccountId }, who imports, as for any write. Returns
  // { [collection]: { inserted, updated, skipped } }, skipped being records deleted here.
  async function importCollections(collections, author = {}) {
    const plan = planImport(collections);
    return ctx.transaction(async (db) => {
      const counts = Object.fromEntries(
        COLLECTIONS.map((collection) => [collection, { inserted: 0, updated: 0, skipped: 0 }]),
      );
      for (const collection of IMPORT_ORDER) {
        if (plan[collection].length === 0) continue;
        const def = DEFS[collection];
        const result = await importCollection(db, def, plan[collection], author);
        counts[collection] = result.counts;
        if (collection === "people") await importBigs(db, result.written);
      }
      return counts;
    });
  }

  // Every record, deleted ones included, from one consistent snapshot. Accounts, invites,
  // settings, photos and the audit log are not records and stay out, which keeps password
  // hashes, Google subjects, invite token hashes and photo bytes out of every export.
  async function exportAll() {
    return ctx.transaction(async (db) => {
      await db.query("set transaction isolation level repeatable read, read only");
      const { rows } = await db.query("select now() as now");
      const collections = {};
      for (const collection of COLLECTIONS) {
        collections[collection] = await readMany(db, DEFS[collection], "true");
      }
      return { exportedAt: iso(rows[0].now), collections };
    });
  }

  return { importCollections, exportAll };
}
