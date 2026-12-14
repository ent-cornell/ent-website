// The seven record collections: list, get, create, update, soft delete and restore.
// Records come back in the API's camelCase shape, field for field as lib/schema.js names
// them, plus the system fields.
import { COLLECTIONS, SCHEMA } from "../schema.js";
import { StoreError, invalid, lineageCycle, notFound, versionConflict } from "./errors.js";
import { insertRow, isPlainObject, iso, unknownKeys, updateRow } from "./sql.js";
import { DEFS, SQL_TYPES, ident } from "./tables.js";

function getDef(collection) {
  const def = DEFS[collection];
  if (!def) throw invalid("Unknown collection.", { collection });
  return def;
}

export function recordNotFound(collection, id) {
  return notFound(SCHEMA[collection].singular.toLowerCase(), id);
}

// Reading ------------------------------------------------------------------------------

const SYSTEM_COLUMNS = [
  't.created_at as "createdAt"',
  't.created_by as "createdBy"',
  't.created_by_person_id as "createdByPersonId"',
  't.updated_at as "updatedAt"',
  't.updated_by as "updatedBy"',
  't.updated_by_person_id as "updatedByPersonId"',
  't.deleted_at as "deletedAt"',
  "t.version",
];

// claimed means an active account links to the person.
const PEOPLE_COLUMNS = [
  `exists (select 1 from accounts a where a.person_id = t.id and a.status = 'active') as claimed`,
  't.reviewed_at as "reviewedAt"',
  't.enriched_fields as "enrichedFields"',
];

function fieldColumn(field) {
  if (field.kind !== "refs") return `t.${ident(field.column)} as ${ident(field.name)}`;
  const { table, owner, target } = field.join;
  return (
    `coalesce((select array_agg(j.${ident(target)} order by j.position) ` +
    `from ${ident(table)} j where j.${ident(owner)} = t.id), '{}') as ${ident(field.name)}`
  );
}

const SELECT = Object.fromEntries(
  COLLECTIONS.map((collection) => {
    const def = DEFS[collection];
    const columns = [
      "t.id",
      ...def.fields.map(fieldColumn),
      ...(collection === "people" ? PEOPLE_COLUMNS : []),
      ...SYSTEM_COLUMNS,
    ];
    return [collection, `select ${columns.join(", ")} from ${ident(def.table)} t`];
  }),
);

const READERS = {
  text: (value) => (value === "" ? null : (value ?? null)),
  int: (value) => value ?? null,
  bool: (value) => value === true,
  list: (value) => value ?? [],
  json: (value) => value ?? [],
  ref: (value) => value ?? null,
  refs: (value) => value ?? [],
};

function toRecord(def, row) {
  const record = { id: row.id };
  for (const field of def.fields) record[field.name] = READERS[field.kind](row[field.name]);
  if (def.collection === "people") {
    record.claimed = row.claimed === true;
    record.reviewedAt = iso(row.reviewedAt);
    record.enrichedFields = row.enrichedFields ?? [];
  }
  record.createdAt = iso(row.createdAt);
  record.createdBy = row.createdBy ?? null;
  record.createdByPersonId = row.createdByPersonId ?? null;
  record.updatedAt = iso(row.updatedAt);
  record.updatedBy = row.updatedBy ?? null;
  record.updatedByPersonId = row.updatedByPersonId ?? null;
  record.deletedAt = iso(row.deletedAt);
  record.version = row.version;
  return record;
}

// `where` and `order` are fixed strings from this module; values go through params.
export async function readMany(db, def, where, params = [], order = "t.created_at, t.id") {
  const { rows } = await db.query(
    `${SELECT[def.collection]} where ${where} order by ${order}`,
    params,
  );
  return rows.map((row) => toRecord(def, row));
}

export async function readOne(db, def, id, { includeDeleted = false } = {}) {
  const where = includeDeleted ? "t.id = $1" : "t.id = $1 and t.deleted_at is null";
  const [record] = await readMany(db, def, where, [id]);
  return record ?? null;
}

// Writing ------------------------------------------------------------------------------

const PEOPLE_FIELDS = new Set(Object.keys(SCHEMA.people.fields));

// Besides schema fields, people accept enrichedFields: an enrichment import or the API can
// say which fields came from public sources and still wait for the member's confirmation.
const WRITABLE = Object.fromEntries(
  COLLECTIONS.map((collection) => {
    const names = [...DEFS[collection].byName.keys()];
    return [collection, new Set(collection === "people" ? [...names, "enrichedFields"] : names)];
  }),
);

function isEmpty(value) {
  if (Array.isArray(value)) return value.length === 0;
  return value === null || value === undefined || value === "";
}

function badValue(field) {
  return invalid(`${field} has the wrong type.`, { field, reason: "type" });
}

function isStringList(value) {
  return Array.isArray(value) && value.every((item) => typeof item === "string");
}

// Each kind checks a value's shape and returns what goes into the column. Content rules
// (lengths, enum options, URL formats) belong to the API's validation, which runs first.
const WRITERS = {
  text(value, name) {
    if (isEmpty(value)) return null;
    if (typeof value !== "string") throw badValue(name);
    return value;
  },
  int(value, name) {
    if (value === null || value === undefined) return null;
    if (!Number.isInteger(value)) throw badValue(name);
    return value;
  },
  bool(value, name) {
    if (value === null || value === undefined) return false;
    if (typeof value !== "boolean") throw badValue(name);
    return value;
  },
  list(value, name) {
    if (value === null || value === undefined) return [];
    if (!isStringList(value)) throw badValue(name);
    return value;
  },
  // node-pg would turn a JS array into a Postgres array, so jsonb goes in as JSON text.
  json(value, name) {
    if (value === null || value === undefined) return "[]";
    if (!Array.isArray(value) || !value.every(isPlainObject)) throw badValue(name);
    return JSON.stringify(value);
  },
  ref(value, name) {
    return WRITERS.text(value, name);
  },
  // A repeated id means nothing, and the join table's key would refuse it.
  refs(value, name) {
    if (value === null || value === undefined) return [];
    if (!isStringList(value)) throw badValue(name);
    return [...new Set(value)];
  },
};

function enrichedFieldsValue(value) {
  if (value === null || value === undefined) return [];
  if (!Array.isArray(value) || !value.every((name) => PEOPLE_FIELDS.has(name))) {
    throw invalid("enrichedFields lists people field names.", { field: "enrichedFields" });
  }
  return [...new Set(value)];
}

// The ids at item[key]: [] when empty, null when the value has the wrong shape.
function idsAt(item, key, many) {
  const value = item[key];
  if (value === null || value === undefined || value === "") return [];
  if (many) return isStringList(value) ? value : null;
  return typeof value === "string" ? [value] : null;
}

function nestedRefIds(field, items) {
  const refs = [];
  for (const { key, of, many } of field.nested) {
    const ids = new Set();
    for (const item of items) {
      const found = idsAt(item, key, many);
      if (found === null) throw badValue(field.name);
      found.forEach((id) => ids.add(id));
    }
    if (ids.size > 0) refs.push({ field: field.name, of, ids: [...ids] });
  }
  return refs;
}

function addValue(def, write, name, value) {
  if (name === "enrichedFields") {
    const stored = enrichedFieldsValue(value);
    write.columns.push({ column: "enriched_fields", type: "text[]", value: stored });
    return;
  }
  const field = def.byName.get(name);
  const stored = WRITERS[field.kind](value, name);
  if (field.kind === "refs") {
    write.joins.push({ field, ids: stored });
    if (stored.length > 0) write.refs.push({ field: name, of: field.of, ids: stored });
    return;
  }
  write.columns.push({ column: field.column, type: SQL_TYPES[field.kind], value: stored });
  if (field.kind === "ref" && stored !== null) {
    write.refs.push({ field: name, of: field.of, ids: [stored] });
  }
  if (field.nested.length > 0) write.refs.push(...nestedRefIds(field, value ?? []));
}

// Splits API-shaped fields into column values, join rows and the ids to check. With
// requireAll (create, or an imported record that is new) every required field must have a
// value; otherwise only the required fields being changed are checked.
export function prepareWrite(def, input, { requireAll = false } = {}) {
  if (!isPlainObject(input)) throw invalid("Expected an object of fields.", {});
  const unknown = unknownKeys(input, WRITABLE[def.collection]);
  if (unknown.length > 0) {
    throw invalid("Unknown fields.", { fields: unknown, reason: "unknown_fields" });
  }
  const missing = def.fields
    .filter((field) => field.spec.required && (requireAll || input[field.name] !== undefined))
    .filter((field) => isEmpty(input[field.name]))
    .map((field) => field.name);
  if (missing.length > 0) {
    throw invalid("Required fields are empty.", { fields: missing, reason: "required" });
  }
  const write = { columns: [], joins: [], refs: [] };
  for (const [name, value] of Object.entries(input)) {
    if (value !== undefined) addValue(def, write, name, value);
  }
  return write;
}

// refs: [{ field, of, ids, id? }], id being the record that links (named in the error).
// Every id must exist; live writes also refuse deleted records, while an import (a backup
// being restored) accepts them. With seesPerson (a writer who isn't an admin), a person the
// writer can't see counts as missing too, so the refusal is the one an unknown id gets.
export async function checkRefs(db, refs, { allowDeleted = false, seesPerson } = {}) {
  const wanted = new Map();
  for (const ref of refs) {
    const ids = wanted.get(ref.of) ?? new Set();
    ref.ids.forEach((id) => ids.add(id));
    wanted.set(ref.of, ids);
  }
  const found = new Set();
  for (const [collection, ids] of wanted) {
    const live = allowDeleted ? "" : " and deleted_at is null";
    const { rows } = await db.query(
      `select id from ${ident(DEFS[collection].table)} where id = any($1::text[])${live}`,
      [[...ids]],
    );
    rows
      .filter((row) => collection !== "people" || !seesPerson || seesPerson(row.id))
      .forEach((row) => found.add(`${collection}:${row.id}`));
  }
  for (const ref of refs) {
    const missing = ref.ids.filter((id) => !found.has(`${ref.of}:${id}`));
    if (missing.length === 0) continue;
    const details = { field: ref.field, ids: missing };
    if (ref.id) details.id = ref.id;
    throw new StoreError(
      "invalid_ref",
      "Some linked records do not exist or were deleted.",
      details,
    );
  }
}

// joins: [{ field, ids }] from prepareWrite. Positions keep the order the record lists.
export async function writeJoins(db, ownerId, joins, { replace }) {
  for (const { field, ids } of joins) {
    const { table, owner, target } = field.join;
    if (replace) {
      await db.query(`delete from ${ident(table)} where ${ident(owner)} = $1`, [ownerId]);
    }
    if (ids.length === 0) continue;
    await db.query(
      `insert into ${ident(table)} (${ident(owner)}, ${ident(target)}, position) ` +
        "select $1, x.id, x.ord - 1 from unnest($2::text[]) with ordinality as x (id, ord)",
      [ownerId, ids],
    );
  }
}

// Links a writer can't see ---------------------------------------------------------------

const hasPeopleLinks = (field) =>
  field.of === "people" || field.nested.some((ref) => ref.of === "people");

// True when a patch sets a field that links to people.
export function touchesPeopleLinks(def, patch) {
  return Object.keys(patch).some((name) => {
    const field = def.byName.get(name);
    return Boolean(field) && patch[name] !== undefined && hasPeopleLinks(field);
  });
}

// `sent` with the ids of `stored` the writer can't see added after it.
function withUnseen(sent, stored, unseen) {
  const list = Array.isArray(sent) ? sent : [];
  const kept = (Array.isArray(stored) ? stored : []).filter(
    (id) => unseen(id) && !list.includes(id),
  );
  return kept.length > 0 ? [...list, ...kept] : sent;
}

// A sent row with the unseen links of the stored row it pairs with.
function rowWithUnseen(field, row, match, unseen) {
  const next = { ...row };
  for (const { key, of, many } of field.nested) {
    if (of !== "people") continue;
    if (many) next[key] = withUnseen(row[key], match[key], unseen);
    else if (isEmpty(row[key]) && unseen(match[key])) next[key] = match[key];
  }
  return next;
}

// Pairs each sent row with a stored row of the same row key, in order among rows with the same
// key; a stored row left unpaired goes, with its links.
function rowsWithUnseen(field, sent, stored, unseen) {
  if (!Array.isArray(sent)) return sent;
  const pool = new Map();
  for (const row of Array.isArray(stored) ? stored : []) {
    const key = row?.[field.rowKey];
    pool.set(key, [...(pool.get(key) ?? []), row]);
  }
  return sent.map((row) => {
    const match = isPlainObject(row) ? pool.get(row[field.rowKey])?.shift() : undefined;
    return match ? rowWithUnseen(field, row, match, unseen) : row;
  });
}

// A change by a writer who isn't an admin can't drop links to people they can't see (hidden,
// deleted): to them those links don't exist. So each people link the patch sets keeps the
// stored ids the writer can't see. A big stays unless the patch names another person; a list
// keeps them after the ids sent; the rows of an objects field (placements) are paired with the
// stored rows by their row key (tables.js ROW_KEYS) and keep theirs.
export function keepUnseenLinks(def, stored, patch, seesPerson) {
  const unseen = (id) => typeof id === "string" && id !== "" && !seesPerson(id);
  const merged = { ...patch };
  for (const [name, value] of Object.entries(patch)) {
    const field = def.byName.get(name);
    if (!field || value === undefined || !hasPeopleLinks(field)) continue;
    if (field.kind === "ref") {
      if (isEmpty(value) && unseen(stored[name])) merged[name] = stored[name];
    } else if (field.kind === "refs") {
      merged[name] = withUnseen(value, stored[name], unseen);
    } else if (field.rowKey) {
      merged[name] = rowsWithUnseen(field, value, stored[name], unseen);
    }
  }
  return merged;
}

// The store methods -----------------------------------------------------------------------

// createdBy and updatedBy: the writer's name, and their person when a member writes.
function actorColumns({ actor, actorPersonId }, { created }) {
  const columns = [
    { column: "updated_by", type: "text", value: actor ?? null },
    { column: "updated_by_person_id", type: "text", value: actorPersonId ?? null },
  ];
  if (!created) return columns;
  return [
    { column: "created_by", type: "text", value: actor ?? null },
    { column: "created_by_person_id", type: "text", value: actorPersonId ?? null },
    ...columns,
  ];
}

export function recordMethods(ctx) {
  async function list(collection, { includeDeleted = false } = {}) {
    const def = getDef(collection);
    return readMany(ctx, def, includeDeleted ? "true" : "t.deleted_at is null");
  }

  async function get(collection, id, { includeDeleted = false } = {}) {
    const def = getDef(collection);
    if (typeof id !== "string") return null;
    return readOne(ctx, def, id, { includeDeleted });
  }

  // options: { actor, actorPersonId } for createdBy and updatedBy, and seesPerson for a writer
  // who isn't an admin (see checkRefs).
  async function create(collection, record, options = {}) {
    const def = getDef(collection);
    if (!isPlainObject(record)) throw invalid("Expected a record.", {});
    const { id, ...fields } = record;
    if (typeof id !== "string" || !def.idPattern.test(id)) {
      throw invalid("The record id has the wrong format.", { field: "id" });
    }
    const write = prepareWrite(def, fields, { requireAll: true });
    if (collection === "people" && fields.bigId === id) throw lineageCycle();
    return ctx.transaction(async (db) => {
      await checkRefs(db, write.refs, { seesPerson: options.seesPerson });
      const idColumn = { column: "id", type: "text", value: id };
      const columns = [idColumn, ...actorColumns(options, { created: true }), ...write.columns];
      await insertRow(db, def.table, columns);
      await writeJoins(db, id, write.joins, { replace: false });
      return readOne(db, def, id, { includeDeleted: true });
    });
  }

  // options as for create, and expectedVersion. With seesPerson, the change keeps the stored
  // links to people the writer can't see (keepUnseenLinks).
  async function update(collection, id, patch, options = {}) {
    const { expectedVersion, seesPerson } = options;
    const def = getDef(collection);
    let write = prepareWrite(def, patch, { requireAll: false });
    if (write.columns.length === 0 && write.joins.length === 0) {
      throw invalid("Nothing to update.", { reason: "empty" });
    }
    if (collection === "people" && patch.bigId === id) throw lineageCycle();
    return ctx.transaction(async (db) => {
      const { rows } = await db.query(
        `select version, deleted_at from ${ident(def.table)} where id = $1 for update`,
        [id],
      );
      const current = rows[0];
      if (!current || current.deleted_at) throw recordNotFound(collection, id);
      const expected = expectedVersion ?? null;
      if (expected !== null && Number(expected) !== current.version) {
        throw versionConflict(current.version);
      }
      await checkRefs(db, write.refs, { seesPerson });
      if (seesPerson && touchesPeopleLinks(def, patch)) {
        // The ids kept are checked already: they were stored, and may be deleted since.
        const stored = await readOne(db, def, id);
        write = prepareWrite(def, keepUnseenLinks(def, stored, patch, seesPerson));
      }
      // updated_by is always set, so refs-only changes still bump version and updated_at.
      await updateRow(db, def.table, id, [...actorColumns(options, {}), ...write.columns]);
      await writeJoins(db, id, write.joins, { replace: true });
      return readOne(db, def, id, { includeDeleted: true });
    });
  }

  async function softDelete(collection, id, { actor, actorPersonId } = {}) {
    const def = getDef(collection);
    return ctx.transaction(async (db) => {
      const { rowCount } = await db.query(
        `update ${ident(def.table)} set deleted_at = now(), updated_by = $2, ` +
          "updated_by_person_id = $3 where id = $1 and deleted_at is null",
        [id, actor ?? null, actorPersonId ?? null],
      );
      if (rowCount === 0) throw recordNotFound(collection, id);
      return readOne(db, def, id, { includeDeleted: true });
    });
  }

  // Restoring a live record changes nothing and returns it.
  async function restore(collection, id, { actor, actorPersonId } = {}) {
    const def = getDef(collection);
    return ctx.transaction(async (db) => {
      await db.query(
        `update ${ident(def.table)} set deleted_at = null, updated_by = $2, ` +
          "updated_by_person_id = $3 where id = $1 and deleted_at is not null",
        [id, actor ?? null, actorPersonId ?? null],
      );
      const record = await readOne(db, def, id, { includeDeleted: true });
      if (!record) throw recordNotFound(collection, id);
      return record;
    });
  }

  // Most recently deleted first.
  async function listDeleted() {
    const entries = [];
    for (const collection of COLLECTIONS) {
      const def = DEFS[collection];
      const records = await readMany(
        ctx,
        def,
        "t.deleted_at is not null",
        [],
        "t.deleted_at desc, t.id",
      );
      entries.push([collection, records]);
    }
    return Object.fromEntries(entries);
  }

  return { list, get, create, update, softDelete, restore, listDeleted };
}
