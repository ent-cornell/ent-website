// Input validation, driven by SCHEMA in schema.js so a field added there is checked here with
// no other change. Each field type has a normalizer: strings are trimmed and empty ones become
// null, emails are lowercased, tags lose repeats, lists drop empty items. Problems are collected
// per field ("experience.0.title" inside objects) and thrown together as one 400.
//
// The server owns id, timestamps, versions and the people sign-in fields; sending them is an
// error, as is any field schema.js doesn't define. `membersOnly` only affects output; `signIn`
// fields (email, NetID) and `ownOnly` fields (the public card's choices) are admin only except
// on the member's own profile.
import {
  COLLECTIONS,
  LIMITS,
  SCHEMA,
  SITE_APPROVAL,
  cleanText,
  isSitePhoto,
  ventureNameKey,
} from "./schema.js";
import { invalid } from "./http/errors.js";
import { recordIdPattern } from "./ids.js";

const SERVER_FIELDS = new Set([
  "id",
  "createdAt",
  "updatedAt",
  "createdBy",
  "updatedBy",
  "createdByPersonId",
  "updatedByPersonId",
  "deletedAt",
  "version",
  "claimed",
  "reviewedAt",
  "enrichedFields",
  "canEdit",
  "siteApprovedAt",
  "siteApprovedBy",
]);

const INVALID = Symbol("invalid");
// A plain address: no ?, &, %, #, / or comma, so a mailto: link built from it can't add
// recipients, a subject or a body.
const EMAIL = /^[a-z0-9._+'-]+@[a-z0-9-]+(\.[a-z0-9-]+)+$/;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const DATE_TIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d{1,6})?)?(Z|[+-]\d{2}:\d{2})$/;
const NETID = /^[a-z]{2,4}[0-9]{1,6}$/;
const UPLOAD_PHOTO = /^upload:[A-Za-z0-9_-]{22}$/;
const LIST_TYPES = new Set(["urls", "enumList", "tags", "refs", "objects", "sources"]);
const MAX_URL = 500;
const MAX_EMAIL = 254;
const MAX_SOURCES = 10;
const MAX_REPORTED_ERRORS = 50;
// A field without a max still has one for raw input: see rawLimit.
const MAX_UNBOUNDED_TEXT = 10_000;
// createdBy as the API writes it: a name, or "Admin (<name>)".
const MAX_ACTOR = 120;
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

const tooLong = (max) => (max ? `too long (max ${max} characters)` : "too long");

// The longest raw string worth cleaning for a field of `max` characters. Cleaning only trims
// and folds whitespace, so a value that needs more than half of it removed to fit is refused
// as it is, before any regex runs over up to a whole request body.
const rawLimit = (max) => (max ?? MAX_UNBOUNDED_TEXT) * 2 + 64;

function normalizeText(value, spec, path, errors, multiline) {
  if (value === null || value === undefined) return null;
  if (typeof value !== "string") return fail(errors, path, "must be text");
  if (value.length > rawLimit(spec.max)) return fail(errors, path, tooLong(spec.max));
  const text = cleanText(value, multiline);
  if (!text) return null;
  if (spec.max && text.length > spec.max) return fail(errors, path, tooLong(spec.max));
  return text;
}

// Passwords and tokens: kept exactly as typed.
function normalizeSecret(value, spec, path, errors) {
  if (value === null || value === undefined || value === "") return null;
  if (typeof value !== "string") return fail(errors, path, "must be text");
  if (spec.max && value.length > spec.max) return fail(errors, path, tooLong(spec.max));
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

// A point in time as an export writes it (2026-12-31T12:00:00.000Z), returned in that form.
function normalizeTimestamp(value, spec, path, errors) {
  if (value === null || value === undefined || value === "") return null;
  const date = typeof value === "string" && DATE_TIME.test(value) ? new Date(value) : null;
  return date && !Number.isNaN(date.getTime())
    ? date.toISOString()
    : fail(errors, path, "use a time like 2026-12-31T12:00:00Z");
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

// Tags with `options` (a list of strings) take only those, matched without regard to case and
// stored as the list spells them, in the order sent.
function tagOption(spec, tag, path, errors) {
  const option = spec.options.find((item) => item.toLowerCase() === tag.toLowerCase());
  return option ?? fail(errors, path, "not one of the options");
}

function normalizeTags(value, spec, path, errors) {
  const normalizeTag = (item) => {
    const tag = normalizeText(item, spec, path, errors, false);
    if (typeof tag !== "string") return tag;
    const text = tag.replace(/\s+/g, " ");
    return spec.options ? tagOption(spec, text, path, errors) : text;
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

// An admin's list of people may run past maxItems: a member's edit keeps the people that member
// can't see next to the ones they send (keepUnseenLinks in lib/store/records.js), which can
// take a list past the limit, and admins still have to be able to save and import it.
function normalizeRefs(value, spec, path, errors, options = {}) {
  const limits = spec.of === "people" && options.isAdmin ? { ...spec, maxItems: null } : spec;
  return normalizeList(value, limits, path, errors, (item) =>
    normalizeRef(item, spec, path, errors),
  );
}

// A file in the site's image folders ("/headshots/x.webp", isSitePhoto in schema.js) or an
// uploaded photo ("upload:<22 characters>").
function normalizePhoto(value, spec, path, errors) {
  if (value === null || value === undefined) return null;
  if (typeof value !== "string") return fail(errors, path, "not a valid photo");
  const text = value.trim();
  if (!text) return null;
  return isSitePhoto(text) || UPLOAD_PHOTO.test(text)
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
  timestamp: normalizeTimestamp,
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

function fieldProblem(key, spec, { serverFields, isAdmin, ownProfile }) {
  if (serverFields?.has(key)) return "set by the server";
  if (!spec) return "unknown field";
  if (spec.adminOnly && !isAdmin) return "admin only";
  // A sign-in field on someone else's profile would let whoever owns that email or NetID in.
  // So would a public card (ownOnly): only its member or an admin puts it on entcornell.com.
  if ((spec.signIn || spec.ownOnly) && !isAdmin && !ownProfile) return "admin only";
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
// Control, format (zero-width), line and paragraph separator characters, and those that show
// as blank or only change how the character before them looks: the Hangul fillers (U+115F,
// U+1160, U+3164, U+FFA0), the blank Braille pattern (U+2800), the variation selectors
// (U+180B to U+180D, U+180F, U+FE00 to U+FE0F, U+E0100 to U+E01EF) and the combining grapheme
// joiner (U+034F, outside the class: a combining mark there reads as part of a sequence).
const HIDDEN_CHARACTERS =
  /[\p{Cc}\p{Cf}\p{Zl}\p{Zp}\p{Variation_Selector}\u115F\u1160\u3164\uFFA0\u2800]|\u034F/u;
// Names the public pages show go live as soon as they are saved, so none may hold a hidden
// character (HIDDEN_CHARACTERS): it changes how the page shows the text without a reader, or an
// admin looking at the change, seeing what changed. That covers a person's name and pledge class
// (a card and the class heading it sits under on the Brothers page) and a venture's name and
// other founders.
const noHiddenCharacters = (value, path, errors) =>
  typeof value === "string" && HIDDEN_CHARACTERS.test(value)
    ? fail(errors, path, "has a hidden character")
    : value;
const FIELD_RULES = {
  people: {
    netid: (value, path, errors) => {
      if (typeof value !== "string") return value;
      const netid = value.toLowerCase();
      return NETID.test(netid) ? netid : fail(errors, path, "not a valid NetID");
    },
    name: noHiddenCharacters,
    pledgeClass: noHiddenCharacters,
  },
  // Ventures are told apart by ventureNameKey, so a name needs a letter or a digit in it.
  ventures: {
    name: (value, path, errors) => {
      if (noHiddenCharacters(value, path, errors) === INVALID) return INVALID;
      if (typeof value !== "string" || ventureNameKey(value) !== "") return value;
      return fail(errors, path, "needs a letter or a digit");
    },
    otherFounders: noHiddenCharacters,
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
  { mode = "create", isAdmin = false, ownProfile = false, prefix = "", errors = new Map() } = {},
) {
  const values = normalizeFields(SCHEMA[collection].fields, input, {
    mode,
    isAdmin,
    ownProfile,
    prefix,
    errors,
    serverFields: SERVER_FIELDS,
  });
  applyFieldRules(collection, values, prefix, errors);
  return { values, errors };
}

// The normalized fields of a record to create (mode "create") or change (mode "patch"), or a
// 400 with every problem. ownProfile: the record is the signed-in member's own profile.
export function validateRecord(
  collection,
  input,
  { mode = "create", isAdmin = false, ownProfile = false } = {},
) {
  requireObject(input, mode);
  const { values, errors } = checkRecord(collection, input, { mode, isAdmin, ownProfile });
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

// The history an export carries. A record the import inserts keeps when and by whom it was
// created (the name, and the member's person with it) and, for people, when the profile was
// last reviewed; the store never applies them to a record that already exists, so an old file
// can't undo a newer review. deletedAt is kept only by db:seed (keepDeleted), which restores a
// backup's deletions too. An admin's check of a venture or a person on entcornell.com
// (siteApprovedAt, and siteApprovedBy with it) is kept on every record the file carries, so a
// restore keeps it.
const HISTORY_FIELDS = {
  createdAt: { type: "timestamp" },
  createdBy: { type: "string", max: MAX_ACTOR },
  createdByPersonId: { type: "ref", of: "people" },
  reviewedAt: { type: "timestamp" },
  deletedAt: { type: "timestamp" },
  siteApprovedAt: { type: "timestamp" },
  siteApprovedBy: { type: "string", max: MAX_ACTOR },
};
// What the database owns or derives: dropped.
const DROPPED_FIELDS = new Set([
  "updatedAt",
  "updatedBy",
  "updatedByPersonId",
  "version",
  "claimed",
]);
const PEOPLE_FIELDS = new Set(Object.keys(SCHEMA.people.fields));
// The fields that sign someone in never come from public sources: a guessed email or NetID
// marked enriched would still let its owner in, so a batch can't mark one.
const SIGN_IN_FIELDS = new Set(
  Object.entries(SCHEMA.people.fields)
    .filter(([, spec]) => spec.signIn)
    .map(([key]) => key),
);

function enrichedList(value, path, errors) {
  const list = listOf(value, path, errors);
  if (list === INVALID) return [];
  const known = list.filter((name) => PEOPLE_FIELDS.has(name));
  if (known.length !== list.length) fail(errors, path, "lists a field people don't have");
  if (known.some((name) => SIGN_IN_FIELDS.has(name))) {
    fail(errors, path, "email and netid can't be marked enriched");
  }
  return [...new Set(known)];
}

function keepsHistory(collection, key, keepDeleted) {
  if (key === "reviewedAt") return collection === "people";
  if (key === "deletedAt") return keepDeleted;
  if (key === "siteApprovedAt" || key === "siteApprovedBy") return SITE_APPROVAL.has(collection);
  return true;
}

// The record's history fields, checked. A missing createdAt or createdBy means "now, by
// whoever imports", so a null one is dropped, and the author's person goes with the name.
function importHistory(collection, record, prefix, errors, keepDeleted) {
  const given = Object.fromEntries(
    Object.entries(record).filter(
      ([key]) => Object.hasOwn(HISTORY_FIELDS, key) && keepsHistory(collection, key, keepDeleted),
    ),
  );
  const history = normalizeFields(HISTORY_FIELDS, given, { mode: "patch", prefix, errors });
  if (history.createdAt === null) delete history.createdAt;
  if (history.createdBy === null) delete history.createdBy;
  if (history.createdBy === undefined || history.createdByPersonId === null) {
    delete history.createdByPersonId;
  }
  // Who checked only comes with when.
  if (history.siteApprovedAt === undefined) delete history.siteApprovedBy;
  // With a check, when the record last changed comes along too: the store only reads it to
  // tell a check still current from one changed since (approvalCurrent in transfer.js).
  if (history.siteApprovedAt && record.updatedAt !== undefined && record.updatedAt !== null) {
    const { updatedAt } = normalizeFields(
      { updatedAt: { type: "timestamp" } },
      { updatedAt: record.updatedAt },
      { mode: "patch", prefix, errors },
    );
    if (updatedAt) history.updatedAt = updatedAt;
  }
  return history;
}

// Ventures had one `category` until migration 0005 put up to three `sectors` in its place. A
// file from before still imports: its category becomes the sector the migration gives it, or
// none (Tech and Other), and an acquired or closed stage becomes the status, as migration 0006
// gives it. A record that carries sectors or a status too keeps those.
const LEGACY_VENTURE_SECTORS = {
  Tech: null,
  AI: "AI",
  Fintech: "Fintech",
  Consumer: "Consumer apps",
  "Food & Beverage": "Consumer goods",
  Fashion: "Consumer goods",
  Retail: "Consumer goods",
  Travel: "Consumer apps",
  Health: "Healthcare",
  "Climate & Energy": "Climate",
  Education: "Education",
  "Media & Creative": "Media",
  Marketplace: "Marketplaces",
  Hardware: "Deeptech",
  Services: "B2B",
  "Social Impact": "Social impact",
  Other: null,
};

const LEGACY_STATUS_STAGES = new Set(["acquired", "closed"]);

function translateLegacy(collection, fields, prefix, errors) {
  if (collection !== "ventures" || !Object.hasOwn(fields, "category")) return fields;
  const { category, ...rest } = fields;
  const empty = category === null || category === undefined || category === "";
  const known = typeof category === "string" && Object.hasOwn(LEGACY_VENTURE_SECTORS, category);
  if (!empty && !known) {
    fail(errors, `${prefix}.category`, "not one of the options");
    return rest;
  }
  const out = { ...rest };
  if (!Object.hasOwn(rest, "status") && LEGACY_STATUS_STAGES.has(rest.stage)) {
    out.status = rest.stage;
  }
  if (Object.hasOwn(rest, "sectors")) return out;
  const sector = known ? LEGACY_VENTURE_SECTORS[category] : null;
  return { ...out, sectors: sector ? [sector] : [] };
}

// One imported record in the shape the store takes: its id and the fields it carries, checked
// like a PATCH, its history, and enrichedFields for people when given. Only the given fields
// are written, so an enrichment batch can carry just the fields it fills in and the rest of the
// record stays; an export carries every field, so it restores whole records. A record that is
// new must hold its required fields (the store checks).
function importRecord(collection, record, prefix, errors, keepDeleted) {
  if (!isPlainObject(record)) return fail(errors, prefix, "must be an object");
  const fields = Object.fromEntries(
    Object.entries(record).filter(
      ([key]) =>
        key !== "id" &&
        key !== "enrichedFields" &&
        !DROPPED_FIELDS.has(key) &&
        !Object.hasOwn(HISTORY_FIELDS, key),
    ),
  );
  const { values } = checkRecord(collection, translateLegacy(collection, fields, prefix, errors), {
    mode: "patch",
    isAdmin: true,
    prefix,
    errors,
  });
  const validId = typeof record.id === "string" && recordIdPattern(collection).test(record.id);
  if (!validId) fail(errors, `${prefix}.id`, "not a valid id");
  const history = importHistory(collection, record, prefix, errors, keepDeleted);
  const out = { id: record.id, ...values, ...history };
  if (record.enrichedFields === undefined) return out;
  if (collection === "people") {
    out.enrichedFields = enrichedList(record.enrichedFields, `${prefix}.enrichedFields`, errors);
  } else {
    fail(errors, `${prefix}.enrichedFields`, "unknown field");
  }
  return out;
}

function importList(collection, records, errors, keepDeleted) {
  const out = [];
  const ids = new Set();
  let skipped = 0;
  records.forEach((record, index) => {
    const prefix = `${collection}.${index}`;
    // Deleted records stay deleted: importing an export must not bring them back.
    if (!keepDeleted && isPlainObject(record) && record.deletedAt) {
      skipped += 1;
      return;
    }
    const normalized = importRecord(collection, record, prefix, errors, keepDeleted);
    if (normalized === INVALID) return;
    if (ids.has(normalized.id)) fail(errors, `${prefix}.id`, "repeated id");
    ids.add(normalized.id);
    out.push(normalized);
  });
  return { records: out, skipped };
}

// Validates POST /admin/import's `collections` ({ people: [...], ... }, as GET /admin/export
// returns them). Returns { collections, skipped } with the deleted records that were skipped
// counted per collection. db:seed passes keepDeleted, which keeps deleted records and their
// deletedAt instead, so a backup comes back whole.
export function validateImport(input, { keepDeleted = false } = {}) {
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
      const result = importList(collection, records, errors, keepDeleted);
      collections[collection] = result.records;
      if (result.skipped > 0) skipped[collection] = result.skipped;
    }
  }
  throwIfErrors(errors);
  return { collections, skipped };
}
