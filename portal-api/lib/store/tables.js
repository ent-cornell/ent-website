// Where each collection lives in Postgres, derived from the field specs in lib/schema.js.
// A new schema field needs a migration (its column is the snake_case of the field name) and,
// at most, one line in the maps below. The tests compare this mapping with the database.
import { recordIdPattern } from "../ids.js";
import { COLLECTIONS, SCHEMA } from "../schema.js";

// Tables named differently from their collection.
const TABLE_NAMES = { classes: "pledge_classes" };

// Columns named differently from snake_case(field).
const COLUMN_NAMES = { classes: { order: "sort_order" } };

// refs fields live in join tables: [table, owner column, target column]. Each join table
// also has a position column that keeps the order the record lists the ids in.
const JOIN_TABLES = {
  ventures: { founderIds: ["venture_founders", "venture_id", "person_id"] },
  contacts: { ownerIds: ["contact_owners", "contact_id", "person_id"] },
  interactions: {
    contactIds: ["interaction_contacts", "interaction_id", "contact_id"],
    personIds: ["interaction_people", "interaction_id", "person_id"],
  },
  competitions: { judgeIds: ["competition_judges", "competition_id", "contact_id"] },
};

// objects fields whose rows link to people: the row fields that pair the rows a member sends
// with the stored ones, so the links that member can't see stay on their row (pairRows in
// records.js). `team` tells one team from another, `place` is where the row ranks.
const ROW_MATCH = {
  competitions: {
    placements: { team: ["ventureId", "ventureName", "teamNames", "personIds"], place: "place" },
  },
};

// How each schema field type is stored.
const KINDS = {
  string: "text",
  text: "text",
  email: "text",
  url: "text",
  date: "text",
  enum: "text",
  photo: "text",
  year: "int",
  int: "int",
  bool: "bool",
  tags: "list",
  enumList: "list",
  urls: "list",
  objects: "json",
  sources: "json",
  ref: "ref",
  refs: "refs",
};

// The SQL type of each kind: parameter casts, and what the tests expect in the database.
export const SQL_TYPES = {
  text: "text",
  int: "integer",
  bool: "boolean",
  list: "text[]",
  json: "jsonb",
  ref: "text",
};

const IDENTIFIER = /^[A-Za-z_][A-Za-z0-9_]*$/;

// Quotes a table, column or alias name. Names only ever come from this file and schema.js,
// never from a request; the check catches a typo before it becomes broken SQL.
export function ident(name) {
  if (!IDENTIFIER.test(name)) throw new Error(`Unexpected SQL identifier: ${name}`);
  return `"${name}"`;
}

function snakeCase(name) {
  return name.replace(/[A-Z]/g, (letter) => `_${letter.toLowerCase()}`);
}

// Ids inside objects fields, such as competitions.placements[].ventureId and personIds.
// jsonb cannot carry foreign keys, so the store checks these on write.
function nestedRefs(spec) {
  if (spec.type !== "objects") return [];
  return Object.entries(spec.fields ?? {})
    .filter(([, sub]) => sub.type === "ref" || sub.type === "refs")
    .map(([key, sub]) => ({ key, of: sub.of, many: sub.type === "refs" }));
}

function rowMatch(collection, name, spec, nested) {
  if (!nested.some((ref) => ref.of === "people")) return null;
  const match = ROW_MATCH[collection]?.[name];
  if (!match) {
    throw new Error(`${collection}.${name}: add the fields that pair its rows to ROW_MATCH`);
  }
  for (const key of [...match.team, match.place]) {
    if (!Object.hasOwn(spec.fields, key)) throw new Error(`${collection}.${name}: no ${key}`);
  }
  return match;
}

function buildField(collection, name, spec) {
  const kind = KINDS[spec.type];
  if (!kind) throw new Error(`${collection}.${name}: no storage defined for type "${spec.type}"`);
  const nested = nestedRefs(spec);
  const field = {
    name,
    kind,
    spec,
    of: spec.of,
    nested,
    rowMatch: rowMatch(collection, name, spec, nested),
  };
  ident(name);
  if (kind !== "refs") {
    const column = COLUMN_NAMES[collection]?.[name] ?? snakeCase(name);
    ident(column);
    return { ...field, column };
  }
  const join = JOIN_TABLES[collection]?.[name];
  if (!join) {
    throw new Error(
      `${collection}.${name}: add its join table to JOIN_TABLES in lib/store/tables.js`,
    );
  }
  join.forEach(ident);
  const [table, owner, target] = join;
  return { ...field, join: { table, owner, target } };
}

function buildCollection(collection) {
  const table = TABLE_NAMES[collection] ?? collection;
  ident(table);
  // A virtual field has no column: the store writes it as others (ventures.siteApproved).
  const fields = Object.entries(SCHEMA[collection].fields)
    .filter(([, spec]) => !spec.virtual)
    .map(([name, spec]) => buildField(collection, name, spec));
  return {
    collection,
    table,
    idPattern: recordIdPattern(collection),
    fields,
    byName: new Map(fields.map((field) => [field.name, field])),
  };
}

export const DEFS = Object.fromEntries(
  COLLECTIONS.map((collection) => [collection, buildCollection(collection)]),
);

// "venture_founders" → "founderIds", to name the field in a foreign key error.
export const JOIN_FIELD_BY_TABLE = Object.fromEntries(
  Object.values(DEFS).flatMap((def) =>
    def.fields.filter((field) => field.join).map((field) => [field.join.table, field.name]),
  ),
);
