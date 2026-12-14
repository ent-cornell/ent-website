// Input validation, driven by SCHEMA in schema.js so a field added there is checked here with
// no other change. Each field type has a normalizer: strings are trimmed and empty ones become
// null, emails are lowercased, tags lose repeats, lists drop empty items. Problems are collected
// per field ("experience.0.title" inside objects) and thrown together as one 400.
//
// The server owns id, timestamps, versions and the people sign-in fields; sending them is an
// error, as is any field schema.js doesn't define. `membersOnly` only affects output.
import { COLLECTIONS, LIMITS, SCHEMA } from "./schema.js";
import { invalid } from "./http/errors.js";
import { recordIdPattern } from "./ids.js";

const SERVER_FIELDS = new Set([
  "id",
  "createdAt",
  "updatedAt",
  "createdBy",
  "updatedBy",
  "deletedAt",
  "version",
  "claimed",
  "reviewedAt",
  "enrichedFields",
]);

const INVALID = Symbol("invalid");
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const NETID = /^[a-z]{2,4}[0-9]{1,6}$/;
const SITE_PHOTO = /^\/[A-Za-z0-9/_.-]+$/;
const UPLOAD_PHOTO = /^upload:[A-Za-z0-9_-]{22}$/;
const LIST_TYPES = new Set(["urls", "enumList", "tags", "refs", "objects", "sources"]);
const MAX_URL = 500;
const MAX_EMAIL = 254;
const MAX_PHOTO_PATH = 300;
const MAX_SOURCES = 10;
const MAX_REPORTED_ERRORS = 50;
const INT_LIMITS = { min: -2147483648, max: 2147483647 };

const SOURCE_FIELDS = {
  kind: { type: "string", max: 20 },
  ref: { type: "string", max: 300 },
  asOf: { type: "date" },
};

function isPlainObject(value) {
  if (value === null || typeof value !== "object" || Array.isArray(value)) return false;
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

function fail(errors, path, message) {
  if (!errors.has(path)) errors.set(path, message);
  return INVALID;
}

function isEmpty(value) {
  return value === null || value === undefined || value === "" || value?.length === 0;
}

function isBlank(value) {
  return isEmpty(value) || value === false || (typeof value === "string" && !value.trim());
}

const join = (prefix, key) => (prefix ? `${prefix}.${key}` : key);

// Trims and removes control characters (Postgres rejects NUL); one-line fields also turn line
// breaks and tabs into spaces.
function cleanText(value, multiline) {
  let text = value.toWellFormed().replace(/\r\n?/g, "\n");
  if (!multiline) text = text.replace(/\s*[\t\n]+\s*/g, " ");
  return text.replace(/\p{Cc}/gu, (char) => (char === "\n" || char === "\t" ? char : "")).trim();
}

function normalizeText(value, spec, path, errors, multiline) {
  if (value === null || value === undefined) return null;
  if (typeof value !== "string") return fail(errors, path, "must be text");
  const text = cleanText(value, multiline);
  if (!text) return null;
  if (spec.max && text.length > spec.max) {
    return fail(errors, path, `too long (max ${spec.max} characters)`);
  }
  return text;
}

// Passwords and tokens: kept exactly as typed.
function normalizeSecret(value, spec, path, errors) {
  if (value === null || value === undefined || value === "") return null;
  if (typeof value !== "string") return fail(errors, path, "must be text");
  if (spec.max && value.length > spec.max) {
    return fail(errors, path, `too long (max ${spec.max} characters)`);
  }
  if (spec.min && value.length < spec.min) {
    return fail(errors, path, `too short (min ${spec.min} characters)`);
  }
  return value;
}

function normalizeEmail(value, spec, path, errors) {
  const text = normalizeText(value, { max: spec.max ?? MAX_EMAIL }, path, errors, false);
  if (text === null || text === INVALID) return text;
  const email = text.toLowerCase();
  return EMAIL.test(email) ? email : fail(errors, path, "not a valid email");
}

function isHttpUrl(text) {
  if (!/^https?:\/\//i.test(text)) return false;
  try {
    const url = new URL(text);
    return (url.protocol === "http:" || url.protocol === "https:") && url.hostname !== "";
  } catch {
    return false;
  }
}

function normalizeUrl(value, spec, path, errors) {
  const text = normalizeText(value, { max: MAX_URL }, path, errors, false);
  if (text === null || text === INVALID) return text;
  return isHttpUrl(text) ? text : fail(errors, path, "must be an http(s) link");
}

function listOf(value, path, errors) {
  if (value === null || value === undefined) return [];
  return Array.isArray(value) ? value : fail(errors, path, "must be a list");
}

function limitItems(list, spec, path, errors) {
  if (spec.maxItems && list.length > spec.maxItems) {
    return fail(errors, path, `too many (max ${spec.maxItems})`);
  }
  return list;
}

// A list of scalars: normalizes each item, drops empty ones and repeats (compared by `key`).
// Item problems are reported on the field itself, where a form shows them.
function normalizeList(value, spec, path, errors, normalizeItem, key = (item) => item) {
  const list = listOf(value, path, errors);
  if (list === INVALID) return INVALID;
  const out = [];
  const seen = new Set();
  for (const item of list) {
    const normalized = normalizeItem(item);
    if (normalized === null || normalized === INVALID || seen.has(key(normalized))) continue;
    seen.add(key(normalized));
    out.push(normalized);
  }
  return limitItems(out, spec, path, errors);
}

function isRealDate(text) {
  if (!DATE.test(text)) return false;
  const date = new Date(`${text}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().startsWith(text);
}

function normalizeDate(value, spec, path, errors) {
  if (value === null || value === undefined) return null;
  const text = typeof value === "string" ? value.trim() : null;
  if (text === "") return null;
  return text && isRealDate(text) ? text : fail(errors, path, "use a date like 2026-12-31");
}

function toInteger(value) {
  if (typeof value === "number") return value;
  if (typeof value === "string" && /^\s*-?\d{1,10}\s*$/.test(value)) return Number(value);
  return Number.NaN;
}

function normalizeInteger(value, path, errors, { min, max }, message) {
  if (value === null || value === undefined || value === "") return null;
  const number = toInteger(value);
  return Number.isInteger(number) && number >= min && number <= max
    ? number
    : fail(errors, path, message);
}

function normalizeYear(value, spec, path, errors) {
  const range = { min: 1950, max: 2100 };
  return normalizeInteger(value, path, errors, range, "must be a year from 1950 to 2100");
}

function normalizeInt(value, spec, path, errors) {
  const range = { min: spec.min ?? INT_LIMITS.min, max: spec.max ?? INT_LIMITS.max };
  const message = `must be a whole number from ${range.min} to ${range.max}`;
  return normalizeInteger(value, path, errors, range, message);
}

function normalizeBool(value, spec, path, errors) {
  if (value === null || value === undefined) return false;
  return typeof value === "boolean" ? value : fail(errors, path, "must be true or false");
}

const isOption = (spec, value) => spec.options.some((option) => option.value === value);

function normalizeEnum(value, spec, path, errors) {
  if (value === null || value === undefined || value === "") return null;
  return isOption(spec, value) ? value : fail(errors, path, "not one of the options");
}

function normalizeEnumList(value, spec, path, errors) {
  return normalizeList(value, spec, path, errors, (item) =>
    isOption(spec, item) ? item : fail(errors, path, "not one of the options"),
  );
}

function normalizeTags(value, spec, path, errors) {
  const normalizeTag = (item) => {
    const tag = normalizeText(item, spec, path, errors, false);
    return typeof tag === "string" ? tag.replace(/\s+/g, " ") : tag;
  };
  return normalizeList(value, spec, path, errors, normalizeTag, (tag) => tag.toLowerCase());
}

function normalizeUrls(value, spec, path, errors) {
  return normalizeList(value, spec, path, errors, (item) => normalizeUrl(item, spec, path, errors));
}

function normalizeRef(value, spec, path, errors) {
  if (value === null || value === undefined || value === "") return null;
  return typeof value === "string" && recordIdPattern(spec.of).test(value)
    ? value
    : fail(errors, path, "not a valid id");
}

function normalizeRefs(value, spec, path, errors) {
  return normalizeList(value, spec, path, errors, (item) => normalizeRef(item, spec, path, errors));
}

// A site image path ("/headshots/x.webp") or an uploaded photo ("upload:<22 characters>").
function normalizePhoto(value, spec, path, errors) {
  if (value === null || value === undefined) return null;
  if (typeof value !== "string") return fail(errors, path, "not a valid photo");
  const text = value.trim();
  if (!text) return null;
  const sitePath = SITE_PHOTO.test(text) && !text.includes("..") && !text.startsWith("//");
  return text.length <= MAX_PHOTO_PATH && (sitePath || UPLOAD_PHOTO.test(text))
    ? text
    : fail(errors, path, "not a valid photo");
}

// A list of objects shaped by `fields`. Entirely empty objects are dropped without complaint;
// the others are validated field by field and stored with every field present.
function normalizeObjectList(value, fields, path, errors, options, keep) {
  const list = listOf(value, path, errors);
  if (list === INVALID) return INVALID;
  const out = [];
  list.forEach((item, index) => {
    const itemPath = `${path}.${index}`;
    if (!isPlainObject(item)) {
      fail(errors, itemPath, "must be an object");
      return;
    }
    if (Object.values(item).every(isBlank)) return;
    const values = normalizeFields(fields, item, {
      ...options,
      mode: "create",
      prefix: itemPath,
      serverFields: null,
    });
    if (keep(values)) out.push(values);
  });
  return out;
}

function normalizeObjects(value, spec, path, errors, options) {
  const keepFilled = (values) => Object.values(values).some((field) => !isBlank(field));
  const out = normalizeObjectList(value, spec.fields, path, errors, options, keepFilled);
  return out === INVALID ? INVALID : limitItems(out, spec, path, errors);
}

// Where a fact came from: [{ kind, ref, asOf }], so stale details can be spotted.
function normalizeSources(value, spec, path, errors, options) {
  const keepSourced = (source) => Boolean(source.kind || source.ref);
  const out = normalizeObjectList(value, SOURCE_FIELDS, path, errors, options, keepSourced);
  if (out === INVALID) return INVALID;
  return out.length > MAX_SOURCES ? fail(errors, path, `too many (max ${MAX_SOURCES})`) : out;
}

const TYPES = {
  string: (value, spec, path, errors) => normalizeText(value, spec, path, errors, false),
  text: (value, spec, path, errors) => normalizeText(value, spec, path, errors, true),
  secret: normalizeSecret,
  email: normalizeEmail,
  url: normalizeUrl,
  urls: normalizeUrls,
  date: normalizeDate,
  year: normalizeYear,
  int: normalizeInt,
  bool: normalizeBool,
  enum: normalizeEnum,
  enumList: normalizeEnumList,
  tags: normalizeTags,
  ref: normalizeRef,
  refs: normalizeRefs,
  objects: normalizeObjects,
  photo: normalizePhoto,
  sources: normalizeSources,
};

function emptyValue(spec) {
  if (LIST_TYPES.has(spec.type)) return [];
  return spec.type === "bool" ? false : null;
}

function fieldProblem(key, spec, { serverFields, isAdmin }) {
  if (serverFields?.has(key)) return "set by the server";
  if (!spec) return "unknown field";
  if (spec.adminOnly && !isAdmin) return "admin only";
  return TYPES[spec.type] ? null : "unsupported field type";
}

// Normalizes the fields `input` holds. In create mode every field ends up in the result (empty
// ones as null, [] or false) and every required field must be filled; in patch mode only the
// given fields are checked, and a required one can't be cleared.
function normalizeFields(fields, input, options) {
  const { mode, prefix = "", errors } = options;
  const values = {};
  for (const [key, raw] of Object.entries(input)) {
    const path = join(prefix, key);
    const spec = Object.hasOwn(fields, key) ? fields[key] : null;
    const problem = fieldProblem(key, spec, options);
    if (problem) {
      fail(errors, path, problem);
      continue;
    }
    const value = TYPES[spec.type](raw, spec, path, errors, options);
    if (value !== INVALID) values[key] = value;
  }
  for (const [key, spec] of Object.entries(fields)) {
    const given = Object.hasOwn(input, key);
    if (mode === "create" && !given) values[key] = emptyValue(spec);
    if (spec.required && (mode === "create" || given) && isEmpty(values[key])) {
      fail(errors, join(prefix, key), "required");
    }
  }
  return values;
}

// Rules a type alone can't express.
const FIELD_RULES = {
  people: {
    netid: (value, path, errors) => {
      if (typeof value !== "string") return value;
      const netid = value.toLowerCase();
      return NETID.test(netid) ? netid : fail(errors, path, "not a valid NetID");
    },
  },
};

function applyFieldRules(collection, values, prefix, errors) {
  for (const [key, rule] of Object.entries(FIELD_RULES[collection] ?? {})) {
    if (!Object.hasOwn(values, key)) continue;
    const value = rule(values[key], join(prefix, key), errors);
    if (value !== INVALID) values[key] = value;
  }
}

function throwIfErrors(errors) {
  if (errors.size === 0) return;
  const fields = Object.fromEntries([...errors].slice(0, MAX_REPORTED_ERRORS));
  throw invalid(
    errors.size === 1 ? "Check the highlighted field." : "Check the highlighted fields.",
    fields,
  );
}

function requireObject(input, mode) {
  if (!isPlainObject(input)) throw invalid("The body must be a JSON object.");
  if (mode === "patch" && Object.keys(input).length === 0) {
    throw invalid("Send at least one field to change.");
  }
}

// Validates one record of a collection without throwing: { values, errors } (errors is a Map
// of field path → message, shared across calls when `errors` is passed in).
function checkRecord(
  collection,
  input,
  { mode = "create", isAdmin = false, prefix = "", errors = new Map() } = {},
) {
  const values = normalizeFields(SCHEMA[collection].fields, input, {
    mode,
    isAdmin,
    prefix,
    errors,
    serverFields: SERVER_FIELDS,
  });
  applyFieldRules(collection, values, prefix, errors);
  return { values, errors };
}

// The normalized fields of a record to create (mode "create") or change (mode "patch"), or a
// 400 with every problem.
export function validateRecord(collection, input, { mode = "create", isAdmin = false } = {}) {
  requireObject(input, mode);
  const { values, errors } = checkRecord(collection, input, { mode, isAdmin });
  throwIfErrors(errors);
  return values;
}

// The same checks for a body that isn't a record (invites, accounts, settings), described with
// the same field specs as schema.js plus "secret" for passwords and tokens.
export function validateBody(fields, input, { mode = "create", isAdmin = false } = {}) {
  requireObject(input, mode);
  const errors = new Map();
  const values = normalizeFields(fields, input, { mode, isAdmin, errors });
  throwIfErrors(errors);
  return values;
}

// Export bookkeeping the import drops (records with a deletedAt are skipped before this).
const IMPORT_SYSTEM_FIELDS = new Set([
  "createdAt",
  "updatedAt",
  "createdBy",
  "updatedBy",
  "deletedAt",
  "version",
  "claimed",
  "reviewedAt",
]);
const PEOPLE_FIELDS = new Set(Object.keys(SCHEMA.people.fields));

function enrichedList(value, path, errors) {
  const list = listOf(value, path, errors);
  if (list === INVALID) return [];
  const known = list.filter((name) => PEOPLE_FIELDS.has(name));
  if (known.length !== list.length) fail(errors, path, "lists a field people don't have");
  return [...new Set(known)];
}

// One imported record in the shape the store takes: its id and the fields it carries, checked
// like a PATCH, plus enrichedFields for people when given. The timestamps and versions an export
// carries are dropped. Only the given fields are written, so an enrichment batch can carry just
// the fields it fills in and the rest of the record stays; an export carries every field, so it
// restores whole records. A record that is new must hold its required fields (the store checks).
function importRecord(collection, record, prefix, errors) {
  if (!isPlainObject(record)) return fail(errors, prefix, "must be an object");
  const fields = Object.fromEntries(
    Object.entries(record).filter(
      ([key]) => key !== "id" && key !== "enrichedFields" && !IMPORT_SYSTEM_FIELDS.has(key),
    ),
  );
  const { values } = checkRecord(collection, fields, {
    mode: "patch",
    isAdmin: true,
    prefix,
    errors,
  });
  const validId = typeof record.id === "string" && recordIdPattern(collection).test(record.id);
  if (!validId) fail(errors, `${prefix}.id`, "not a valid id");
  const out = { id: record.id, ...values };
  if (record.enrichedFields === undefined) return out;
  if (collection === "people") {
    out.enrichedFields = enrichedList(record.enrichedFields, `${prefix}.enrichedFields`, errors);
  } else {
    fail(errors, `${prefix}.enrichedFields`, "unknown field");
  }
  return out;
}

function importList(collection, records, errors) {
  const out = [];
  const ids = new Set();
  let skipped = 0;
  records.forEach((record, index) => {
    const prefix = `${collection}.${index}`;
    // Deleted records stay deleted: importing an export must not bring them back.
    if (isPlainObject(record) && record.deletedAt) {
      skipped += 1;
      return;
    }
    const normalized = importRecord(collection, record, prefix, errors);
    if (normalized === INVALID) return;
    if (ids.has(normalized.id)) fail(errors, `${prefix}.id`, "repeated id");
    ids.add(normalized.id);
    out.push(normalized);
  });
  return { records: out, skipped };
}

// Validates POST /admin/import's `collections` ({ people: [...], ... }, as GET /admin/export
// returns them). Returns { collections, skipped } with the deleted records that were skipped
// counted per collection.
export function validateImport(input) {
  if (!isPlainObject(input)) {
    throw invalid("Send { collections: { people: [...], ... } }.", {
      collections: "must be an object",
    });
  }
  const errors = new Map();
  const collections = {};
  const skipped = {};
  for (const [collection, records] of Object.entries(input)) {
    if (!COLLECTIONS.includes(collection)) {
      fail(errors, collection, "unknown collection");
    } else if (!Array.isArray(records)) {
      fail(errors, collection, "must be a list");
    } else if (records.length > LIMITS.maxRecordsPerCollection) {
      fail(errors, collection, `too many records (max ${LIMITS.maxRecordsPerCollection})`);
    } else {
      const result = importList(collection, records, errors);
      collections[collection] = result.records;
      if (result.skipped > 0) skipped[collection] = result.skipped;
    }
  }
  throwIfErrors(errors);
  return { collections, skipped };
}
