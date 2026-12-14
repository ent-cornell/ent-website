// The seven record collections: list, get, create, update, soft delete and restore.
// Records come back in the API's camelCase shape, field for field as lib/schema.js names
// them, plus the system fields.
import {
  COLLECTIONS,
  SCHEMA,
  SITE_APPROVAL,
  SITE_PERSON_STATUSES,
  approvalNameKey,
} from "../schema.js";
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

// An author's person: the one the row names or, when it names none (a member who wrote before
// they had a profile, or after it was deleted), the one the writing account is linked to now.
// The account itself never leaves the store.
function authorPerson(author) {
  return (
    `coalesce(t.${author}_by_person_id, (select a.person_id from accounts a ` +
    `where a.id = t.${author}_by_account_id)) as "${author}ByPersonId"`
  );
}

const SYSTEM_COLUMNS = [
  't.created_at as "createdAt"',
  't.created_by as "createdBy"',
  authorPerson("created"),
  't.updated_at as "updatedAt"',
  't.updated_by as "updatedBy"',
  authorPerson("updated"),
  't.deleted_at as "deletedAt"',
  "t.version",
];

// When an admin approved a venture or a person for entcornell.com, and who, by name
// (siteApproved in schema.js; migrations 0009 and 0011). The approving account stays in the
// store.
const SITE_COLUMNS = [
  't.site_approved_at as "siteApprovedAt"',
  't.site_approved_by as "siteApprovedBy"',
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
      ...(SITE_APPROVAL.has(collection) ? SITE_COLUMNS : []),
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
  if (SITE_APPROVAL.has(def.collection)) {
    record.siteApprovedAt = iso(row.siteApprovedAt);
    record.siteApprovedBy = row.siteApprovedBy ?? null;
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
// People and ventures accept siteApproved, which has no column of its own (siteApprovalColumns).
const EXTRA_WRITABLE = { people: ["enrichedFields", "siteApproved"], ventures: ["siteApproved"] };
const WRITABLE = Object.fromEntries(
  COLLECTIONS.map((collection) => {
    const names = [...DEFS[collection].byName.keys()];
    return [collection, new Set([...names, ...(EXTRA_WRITABLE[collection] ?? [])])];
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
  if (name === "siteApproved") {
    write.siteApproved = WRITERS.bool(value, name);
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

// Splits API-shaped fields into column values, join rows and the ids to check, and for a
// venture or a person whether siteApproved was sent (write.siteApproved: true, false or undefined). With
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
  const write = { columns: [], joins: [], refs: [], siteApproved: undefined };
  for (const [name, value] of Object.entries(input)) {
    if (value !== undefined) addValue(def, write, name, value);
  }
  return write;
}

// refs: [{ field, of, ids, id? }], id being the record that links (named in the error).
// Every id must exist; live writes also refuse deleted records, while an import (a backup
// being restored) accepts them. With seesPerson (a writer who isn't an admin), a person the
// writer can't see counts as missing too, so the refusal is the one an unknown id gets. The
// view seesPerson comes from was read before the write, so each person's hidden flag is read
// again here and held until the write commits: someone hidden meanwhile is refused too, unless
// they are the writer (actorPersonId).
export async function checkRefs(
  db,
  refs,
  { allowDeleted = false, seesPerson, actorPersonId } = {},
) {
  const wanted = new Map();
  for (const ref of refs) {
    const ids = wanted.get(ref.of) ?? new Set();
    ref.ids.forEach((id) => ids.add(id));
    wanted.set(ref.of, ids);
  }
  const found = new Set();
  for (const [collection, ids] of wanted) {
    const live = allowDeleted ? "" : " and deleted_at is null";
    const viewed = collection === "people" && Boolean(seesPerson);
    const { rows } = await db.query(
      `select id, ${viewed ? "hidden" : "false as hidden"} from ${ident(DEFS[collection].table)} ` +
        `where id = any($1::text[])${live}${viewed ? " for share" : ""}`,
      [[...ids]],
    );
    rows
      .filter((row) => !viewed || (seesPerson(row.id) && (!row.hidden || row.id === actorPersonId)))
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

// A stored row as the writer saw it: without the people they can't see.
function seenRow(field, row, unseen) {
  const seen = { ...row };
  for (const { key, of, many } of field.nested) {
    if (of !== "people") continue;
    if (many) seen[key] = (Array.isArray(row[key]) ? row[key] : []).filter((id) => !unseen(id));
    else if (unseen(row[key])) seen[key] = null;
  }
  return seen;
}

function sameValue(a, b) {
  if (isEmpty(a) || isEmpty(b)) return isEmpty(a) && isEmpty(b);
  if (Array.isArray(a) && Array.isArray(b)) {
    return a.length === b.length && a.every((item, index) => item === b[index]);
  }
  return a === b;
}

function sameRow(a, b) {
  return [...new Set([...Object.keys(a), ...Object.keys(b)])].every((key) =>
    sameValue(a[key], b[key]),
  );
}

// How many of the fields that tell one team from another two rows share: the same venture,
// venture name or team names, or someone in both teams.
function sharedTeam(match, a, b) {
  return match.team.filter((key) => {
    if (Array.isArray(a[key]) && Array.isArray(b[key])) {
      return a[key].some((id) => b[key].includes(id));
    }
    return !isEmpty(a[key]) && a[key] === b[key];
  }).length;
}

// True when two rows name different teams: another venture, venture name or team names.
function otherTeam(match, a, b) {
  return match.team.some(
    (key) => !Array.isArray(a[key]) && !isEmpty(a[key]) && !isEmpty(b[key]) && a[key] !== b[key],
  );
}

// True when a row names no team: no venture, venture name, team names or team member.
function noTeam(match, row) {
  return match.team.every((key) => isEmpty(row[key]));
}

// The one row of `indexes` that names no team, or undefined when there are none or several.
function loneNoTeam(match, rows, indexes) {
  const found = indexes.filter((index) => noTeam(match, rows[index]));
  return found.length === 1 ? found[0] : undefined;
}

// Which stored row each sent row is (sent index → stored index), in four passes, each over the
// rows still unpaired: a row sent back as the writer saw it; then a row of the same team, the
// one sharing the most first, then one with the same place; then, for a row whose team the
// writer may have just named, a row of the same place, in order, unless the two name different
// teams; then the one sent row that names no team with the one stored row the writer saw with
// no team (its team is all people they can't see), so changing that row's place or prize keeps
// its team.
function pairRows(match, sent, seen) {
  const pairs = new Map();
  const free = new Set(seen.keys());
  const take = (from, to) => {
    pairs.set(from, to);
    free.delete(to);
  };
  const unpaired = () => [...sent.keys()].filter((index) => !pairs.has(index));
  for (const index of unpaired()) {
    const to = [...free].find((stored) => sameRow(sent[index], seen[stored]));
    if (to !== undefined) take(index, to);
  }
  const candidates = unpaired().flatMap((index) =>
    [...free].map((stored) => ({
      index,
      stored,
      shared: sharedTeam(match, sent[index], seen[stored]),
      place: sameValue(sent[index][match.place], seen[stored][match.place]) ? 1 : 0,
    })),
  );
  candidates
    .filter((candidate) => candidate.shared > 0)
    .sort((a, b) => b.shared - a.shared || b.place - a.place || a.stored - b.stored)
    .forEach(({ index, stored }) => {
      if (!pairs.has(index) && free.has(stored)) take(index, stored);
    });
  for (const index of unpaired()) {
    const to = [...free].find(
      (stored) =>
        sameValue(sent[index][match.place], seen[stored][match.place]) &&
        !otherTeam(match, sent[index], seen[stored]),
    );
    if (to !== undefined) take(index, to);
  }
  const lone = loneNoTeam(match, sent, unpaired());
  const to = loneNoTeam(match, seen, [...free]);
  if (lone !== undefined && to !== undefined) take(lone, to);
  return pairs;
}

// Each sent row keeps the unseen links of the stored row it pairs with (pairRows); a stored row
// left unpaired goes, with its links.
function rowsWithUnseen(field, sent, stored, unseen) {
  if (!Array.isArray(sent)) return sent;
  const rows = (Array.isArray(stored) ? stored : []).filter(isPlainObject);
  const seen = rows.map((row) => seenRow(field, row, unseen));
  const sentRows = sent.map((row) => (isPlainObject(row) ? row : {}));
  const pairs = pairRows(field.rowMatch, sentRows, seen);
  return sent.map((row, index) =>
    pairs.has(index) ? rowWithUnseen(field, row, rows[pairs.get(index)], unseen) : row,
  );
}

// A change by a writer who isn't an admin can't drop links to people they can't see (hidden,
// deleted): to them those links don't exist. So each people link the patch sets keeps the
// stored ids the writer can't see. A big stays unless the patch names another person; a list
// keeps them after the ids sent; the rows of an objects field (placements) are paired with the
// stored rows (pairRows, by the fields tables.js ROW_MATCH names) and keep theirs.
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
    } else if (field.rowMatch) {
      merged[name] = rowsWithUnseen(field, value, stored[name], unseen);
    }
  }
  return merged;
}

// Approval for entcornell.com --------------------------------------------------------------

// True when a write sets nothing at all.
export function isEmptyWrite(write) {
  return write.columns.length === 0 && write.joins.length === 0 && write.siteApproved === undefined;
}

const founderSet = (ids) => [...new Set(ids ?? [])].sort().join(" ");

// A venture goes back to an admin when a member changes who the public page names as founders
// (adds or removes anyone in founderIds, a claim included, the order doesn't count; or
// otherFounders in any way but letter case and spacing), its name in any way but letter case and
// spacing (approvalNameKey) or its logo.
function ventureNeedsApproval(stored, after) {
  const founders = founderSet(after("founderIds")) !== founderSet(stored.founderIds);
  const named = (field) => approvalNameKey(after(field)) !== approvalNameKey(stored[field]);
  const logo = (after("logo") ?? null) !== (stored.logo ?? null);
  return founders || named("name") || named("otherFounders") || logo;
}

// A person's card goes back to an admin when the member changes their name or pledge class in any
// way but letter case and spacing (the class names a section heading on the page), or their
// photo, or turns their email on, or changes the email the card shows, or moves their status
// from one the page leaves out (alumni) to one it lists. Turning showOnSite
// off needs nothing: the feed leaves them out at once.
function personNeedsApproval(stored, after) {
  const keyed = (field) => approvalNameKey(after(field)) !== approvalNameKey(stored[field]);
  const named = keyed("name") || keyed("pledgeClass");
  const photo = (after("photo") ?? null) !== (stored.photo ?? null);
  const emailOn = after("showEmailOnSite") === true;
  const email = emailOn && (!stored.showEmailOnSite || after("email") !== stored.email);
  const shown = (status) => SITE_PERSON_STATUSES.includes(status);
  const back = !shown(stored.status) && shown(after("status"));
  return named || photo || email || back;
}

// What a write does to a venture's or a person's approval (siteApproved in schema.js): true
// approves it now, false takes the approval away, undefined leaves it as it is. siteApproved,
// when sent (only admins may), decides. Otherwise a write by anyone but an admin (`resets`) that
// changes what the public page shows (ventureNeedsApproval, personNeedsApproval) takes the
// approval away, so it goes back to an admin before it shows again. Its other changes keep it.
// `stored` is the record before the write, `merged` the fields written, with the links the
// writer can't see kept (keepUnseenLinks).
export function siteApprovalChange(def, { sent, stored, merged, resets }) {
  if (!SITE_APPROVAL.has(def.collection)) return undefined;
  if (sent !== undefined) return sent;
  if (!resets || !stored?.siteApprovedAt) return undefined;
  const after = (field) => (merged[field] === undefined ? stored[field] : merged[field]);
  const changed = def.collection === "people" ? personNeedsApproval : ventureNeedsApproval;
  return changed(stored, after) ? false : undefined;
}

// The columns an approval change writes: approving stamps the time (the transaction's now(), so
// it equals the new updatedAt) and who approves, as authorColumns names a writer; taking it
// away clears all three. `key` names each one in the record shape the test store keeps.
export function siteApprovalColumns(approved, { actor, actorAccountId } = {}, time = null) {
  return [
    { key: "siteApprovedAt", column: "site_approved_at", type: "timestamptz", value: time },
    { key: "siteApprovedBy", column: "site_approved_by", type: "text", value: actor },
    {
      key: "siteApprovedByAccountId",
      column: "site_approved_by_account_id",
      type: "text",
      value: actorAccountId,
    },
  ].map((column) => ({ ...column, value: approved ? (column.value ?? null) : null }));
}

// The transaction's now(): the time the touch trigger gives updatedAt in the same write.
export async function transactionTime(db) {
  const { rows } = await db.query("select now() as now");
  return rows[0].now;
}

// The store methods -----------------------------------------------------------------------

// updatedBy, and createdBy too for a new record: the writer's name and, when a Google account
// writes, the account and the person it is linked to (none before the member has a profile).
export function authorColumns({ actor, actorPersonId, actorAccountId }, { created }) {
  const author = (prefix) => [
    { column: `${prefix}_by`, type: "text", value: actor ?? null },
    { column: `${prefix}_by_person_id`, type: "text", value: actorPersonId ?? null },
    { column: `${prefix}_by_account_id`, type: "text", value: actorAccountId ?? null },
  ];
  return created ? [...author("created"), ...author("updated")] : author("updated");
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

  // options: { actor, actorPersonId, actorAccountId } for createdBy and updatedBy, and seesPerson
  // for a writer who isn't an admin (see checkRefs).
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
      await checkRefs(db, write.refs, {
        seesPerson: options.seesPerson,
        actorPersonId: options.actorPersonId,
      });
      const idColumn = { column: "id", type: "text", value: id };
      const approval = write.siteApproved
        ? siteApprovalColumns(true, options, await transactionTime(db))
        : [];
      const columns = [
        idColumn,
        ...authorColumns(options, { created: true }),
        ...write.columns,
        ...approval,
      ];
      await insertRow(db, def.table, columns);
      await writeJoins(db, id, write.joins, { replace: false });
      return readOne(db, def, id, { includeDeleted: true });
    });
  }

  // options as for create, expectedVersion, and resetsSiteApproval for a venture or a person
  // written by anyone but an admin (siteApprovalChange). With seesPerson, the change keeps the stored links
  // to people the writer can't see (keepUnseenLinks).
  async function update(collection, id, patch, options = {}) {
    const { expectedVersion, seesPerson, actorPersonId, resetsSiteApproval } = options;
    const def = getDef(collection);
    let write = prepareWrite(def, patch, { requireAll: false });
    if (isEmptyWrite(write)) throw invalid("Nothing to update.", { reason: "empty" });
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
      await checkRefs(db, write.refs, { seesPerson, actorPersonId });
      const keepsUnseen = Boolean(seesPerson) && touchesPeopleLinks(def, patch);
      const resets = Boolean(resetsSiteApproval) && SITE_APPROVAL.has(collection);
      const stored = keepsUnseen || resets ? await readOne(db, def, id) : null;
      let merged = patch;
      if (keepsUnseen) {
        // The ids kept are checked already: they were stored, and may be deleted since.
        merged = keepUnseenLinks(def, stored, patch, seesPerson);
        write = { ...prepareWrite(def, merged), siteApproved: write.siteApproved };
      }
      const approval = siteApprovalChange(def, {
        sent: write.siteApproved,
        stored,
        merged,
        resets,
      });
      const approvalColumns =
        approval === undefined
          ? []
          : siteApprovalColumns(approval, options, approval ? await transactionTime(db) : null);
      // updated_by is always set, so refs-only changes still bump version and updated_at.
      await updateRow(db, def.table, id, [
        ...authorColumns(options, { created: false }),
        ...write.columns,
        ...approvalColumns,
      ]);
      await writeJoins(db, id, write.joins, { replace: true });
      return readOne(db, def, id, { includeDeleted: true });
    });
  }

  // Deleting a person takes their entcornell.com approval away, so a restore sends the card back
  // to an admin instead of showing it at once.
  async function softDelete(collection, id, { actor, actorPersonId, actorAccountId } = {}) {
    const def = getDef(collection);
    const approval =
      collection === "people"
        ? "site_approved_at = null, site_approved_by = null, site_approved_by_account_id = null, "
        : "";
    return ctx.transaction(async (db) => {
      const { rowCount } = await db.query(
        `update ${ident(def.table)} set deleted_at = now(), ${approval}updated_by = $2, ` +
          "updated_by_person_id = $3, updated_by_account_id = $4 " +
          "where id = $1 and deleted_at is null",
        [id, actor ?? null, actorPersonId ?? null, actorAccountId ?? null],
      );
      if (rowCount === 0) throw recordNotFound(collection, id);
      return readOne(db, def, id, { includeDeleted: true });
    });
  }

  // Restoring a live record changes nothing and returns it.
  async function restore(collection, id, { actor, actorPersonId, actorAccountId } = {}) {
    const def = getDef(collection);
    return ctx.transaction(async (db) => {
      await db.query(
        `update ${ident(def.table)} set deleted_at = null, updated_by = $2, ` +
          "updated_by_person_id = $3, updated_by_account_id = $4 " +
          "where id = $1 and deleted_at is not null",
        [id, actor ?? null, actorPersonId ?? null, actorAccountId ?? null],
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
