// An in-memory stand-in for lib/store (Postgres), so the API tests run without a database. It
// uses the test's clock wherever Postgres uses now(), which lets a test move time forward.
// It keeps the store's contract and shares the store's own input checks (prepareWrite,
// planImport), so it refuses what Postgres refuses with the same StoreError codes and details;
// test/store/contract.test.js runs the same scenarios on both stores to keep them in step.
// Records are copied in and out, so a handler can't change stored data by mutating what it got.
import { COLLECTIONS, SCHEMA, SITE_APPROVAL, ventureNameKey } from "../../lib/schema.js";
import {
  StoreError,
  invalid,
  lineageCycle,
  ventureNameTaken,
  versionConflict,
} from "../../lib/store/errors.js";
import {
  isEmptyWrite,
  keepUnseenLinks,
  prepareWrite,
  recordNotFound,
  siteApprovalChange,
  siteApprovalColumns,
  touchesPeopleLinks,
} from "../../lib/store/records.js";
import {
  CURRENT_STATUSES,
  SEMESTER_ACTOR,
  isDay,
  planSemester,
  semesterAuditEntry,
} from "../../lib/semester.js";
import { isPlainObject } from "../../lib/store/sql.js";
import { DEFS } from "../../lib/store/tables.js";
import {
  IMPORT_ORDER,
  INSERT_ONLY,
  importError,
  importedSystem,
  planImport,
} from "../../lib/store/transfer.js";
import { supportMethods } from "./memorySupport.js";

const clone = (value) => structuredClone(value);
const UNIQUE = { people: ["email", "netid"], classes: ["name"] };
// The fields that can hold "upload:<id>", per collection.
const PHOTO_FIELDS = Object.fromEntries(
  COLLECTIONS.map((collection) => [
    collection,
    Object.keys(SCHEMA[collection].fields).filter(
      (name) => SCHEMA[collection].fields[name].type === "photo",
    ),
  ]),
);

// Postgres column → the field it holds, to turn prepareWrite's output back into fields.
const COLUMN_FIELDS = Object.fromEntries(
  COLLECTIONS.map((collection) => [
    collection,
    new Map([
      ...DEFS[collection].fields
        .filter((field) => field.column)
        .map((field) => [field.column, field]),
      ["enriched_fields", { name: "enrichedFields", kind: "list" }],
    ]),
  ]),
);

// How the store reads each kind of column back (records.js READERS).
const READ = {
  text: (value) => (value === "" ? null : (value ?? null)),
  int: (value) => value ?? null,
  bool: (value) => value === true,
  list: (value) => value ?? [],
  json: (value) => value ?? [],
  ref: (value) => value ?? null,
  refs: (value) => value ?? [],
};

const compare = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
const byCreated = (a, b) => compare(a.createdAt, b.createdAt) || compare(a.id, b.id);
const byDeleted = (a, b) => compare(b.deletedAt, a.deletedAt) || compare(a.id, b.id);

function getDef(collection) {
  const def = DEFS[collection];
  if (!def) throw invalid("Unknown collection.", { collection });
  return def;
}

// { columns, joins } from prepareWrite as field values; jsonb columns arrive as JSON text.
function writtenValues(def, { columns = [], joins = [] }) {
  const values = {};
  for (const { column, value } of columns) {
    const field = COLUMN_FIELDS[def.collection].get(column);
    values[field.name] = field.kind === "json" ? JSON.parse(value) : clone(value);
  }
  for (const { field, ids } of joins) values[field.name] = [...ids];
  return values;
}

// siteApprovalColumns as the fields of a row.
const approvalValues = (columns) =>
  Object.fromEntries(columns.map(({ key, value }) => [key, value]));

// The system dates and authors an import keeps; an existing record keeps its own creation
// and review.
function systemValues(system, { exists }) {
  return Object.fromEntries(
    system
      .filter(({ key }) => !exists || !INSERT_ONLY.has(key))
      .map(({ key, value }) => [key, value instanceof Date ? value.toISOString() : value]),
  );
}

export function createMemoryStore({ now = () => new Date() } = {}) {
  // The last day the semester update ran (settings.semester_last_run), and a switch that makes
  // the next runs fail, for the tests of a failing run.
  const semesterState = { lastRun: null };
  let failSemester = false;
  let tables = Object.fromEntries(COLLECTIONS.map((collection) => [collection, new Map()]));
  const accounts = new Map();
  const iso = () => now().toISOString();

  // An author's person, as SYSTEM_COLUMNS in records.js reads it: the row's own, or else the
  // one the writing account is linked to now.
  const authorPerson = (personId, accountId) =>
    personId ?? (accountId ? (accounts.get(accountId)?.personId ?? null) : null);

  function output(collection, row) {
    const record = { id: row.id };
    for (const field of DEFS[collection].fields) {
      record[field.name] = clone(READ[field.kind](row[field.name]));
    }
    if (collection === "people") {
      record.claimed = [...accounts.values()].some(
        (account) => account.personId === row.id && account.status === "active",
      );
      record.reviewedAt = row.reviewedAt ?? null;
      record.enrichedFields = [...(row.enrichedFields ?? [])];
    }
    if (SITE_APPROVAL.has(collection)) {
      record.siteApprovedAt = row.siteApprovedAt ?? null;
      record.siteApprovedBy = row.siteApprovedBy ?? null;
    }
    record.createdAt = row.createdAt;
    record.createdBy = row.createdBy ?? null;
    record.createdByPersonId = authorPerson(row.createdByPersonId, row.createdByAccountId);
    record.updatedAt = row.updatedAt;
    record.updatedBy = row.updatedBy ?? null;
    record.updatedByPersonId = authorPerson(row.updatedByPersonId, row.updatedByAccountId);
    record.deletedAt = row.deletedAt ?? null;
    record.version = row.version;
    return record;
  }

  function sorted(collection, filter = () => true) {
    return [...tables[collection].values()].filter(filter).sort(byCreated);
  }

  // Like checkRefs in records.js: every id must exist, live writes refuse deleted ones, and a
  // writer with seesPerson can't link to a person they can't see, nor to one hidden since
  // seesPerson was read, unless that is the writer.
  function checkRefs(refs, { allowDeleted = false, seesPerson, actorPersonId } = {}) {
    for (const ref of refs) {
      const missing = ref.ids.filter((id) => {
        const row = tables[ref.of].get(id);
        const hidden = row?.hidden === true && id !== actorPersonId;
        const unseen = ref.of === "people" && seesPerson && (!seesPerson(id) || hidden);
        return !row || (!allowDeleted && row.deletedAt) || unseen;
      });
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

  const checkLivePerson = (personId) => {
    if (personId) checkRefs([{ field: "personId", of: "people", ids: [personId] }]);
  };

  // ventures_name_key (migrations 0007 and 0008): one live venture per name key; a name without one
  // (null, or no letter or digit) never clashes.
  function checkVentureName(row) {
    const key = ventureNameKey(row.name);
    if (key === "") return;
    const clash = [...tables.ventures.values()].some(
      (other) => other.id !== row.id && !other.deletedAt && ventureNameKey(other.name) === key,
    );
    if (clash) throw ventureNameTaken();
  }

  // The partial unique indexes: one live record per email, NetID or class name, any case, and
  // per venture name key.
  function checkUnique(collection, row) {
    if (row.deletedAt) return;
    if (collection === "ventures") checkVentureName(row);
    for (const field of UNIQUE[collection] ?? []) {
      const value = row[field];
      if (typeof value !== "string") continue;
      const clash = [...tables[collection].values()].some(
        (other) =>
          other.id !== row.id &&
          !other.deletedAt &&
          typeof other[field] === "string" &&
          other[field].toLowerCase() === value.toLowerCase(),
      );
      if (clash) {
        throw new StoreError("conflict", "That value is already used by another record.", {
          field,
        });
      }
    }
  }

  // The check_lineage trigger: a big may not be the person or one of their littles, counting
  // deleted people too.
  function checkLineage(id, bigId) {
    if (!bigId) return;
    if (bigId === id) throw lineageCycle();
    const seen = new Set();
    let current = tables.people.get(bigId)?.bigId ?? null;
    while (current && !seen.has(current)) {
      if (current === id) throw lineageCycle();
      seen.add(current);
      current = tables.people.get(current)?.bigId ?? null;
    }
  }

  // The touch_record trigger: every update bumps updatedAt and version. `time` is the
  // transaction's now() when the write needs it twice.
  const touch = (row, time = iso()) => ({ ...row, updatedAt: time, version: row.version + 1 });

  function liveRow(collection, id) {
    const row = tables[collection].get(id);
    if (!row || row.deletedAt) throw recordNotFound(collection, id);
    return row;
  }

  function insert(def, id, values, { actor, actorPersonId, actorAccountId, system = {}, time }) {
    time ??= iso();
    const row = {
      id,
      ...values,
      createdAt: time,
      createdBy: actor ?? null,
      createdByPersonId: actorPersonId ?? null,
      createdByAccountId: actorAccountId ?? null,
      updatedAt: time,
      updatedBy: actor ?? null,
      updatedByPersonId: actorPersonId ?? null,
      updatedByAccountId: actorAccountId ?? null,
      deletedAt: null,
      version: 1,
      ...system,
    };
    if (def.collection === "people") {
      row.reviewedAt ??= null;
      row.enrichedFields ??= [];
    }
    if (tables[def.collection].has(id)) {
      throw new StoreError("conflict", "That value is already used by another record.", {
        field: "id",
      });
    }
    checkUnique(def.collection, row);
    tables[def.collection].set(id, row);
    return row;
  }

  // Synchronous, so accounts.createProfile can make a person with nothing awaited in between.
  function createRecord(collection, record, options = {}) {
    const { seesPerson, actorPersonId } = options;
    const def = getDef(collection);
    if (!isPlainObject(record)) throw invalid("Expected a record.", {});
    const { id, ...fields } = record;
    if (typeof id !== "string" || !def.idPattern.test(id)) {
      throw invalid("The record id has the wrong format.", { field: "id" });
    }
    const write = prepareWrite(def, fields, { requireAll: true });
    if (collection === "people" && fields.bigId === id) throw lineageCycle();
    checkRefs(write.refs, { seesPerson, actorPersonId });
    const time = iso();
    const values = {
      ...writtenValues(def, write),
      ...(write.siteApproved ? approvalValues(siteApprovalColumns(true, options, time)) : {}),
    };
    if (collection === "people") checkLineage(id, values.bigId);
    return output(collection, insert(def, id, values, { ...options, time }));
  }

  // updatedBy, its person and its account, as authorColumns in records.js writes them.
  const updatedBy = ({ actor, actorPersonId, actorAccountId } = {}) => ({
    updatedBy: actor ?? null,
    updatedByPersonId: actorPersonId ?? null,
    updatedByAccountId: actorAccountId ?? null,
  });

  function reviewPerson(personId, options = {}) {
    const current = liveRow("people", personId);
    const next = {
      ...touch(current),
      ...updatedBy(options),
      reviewedAt: iso(),
      enrichedFields: [],
    };
    tables.people.set(personId, next);
    return output("people", next);
  }

  const records = {
    async list(collection, { includeDeleted = false } = {}) {
      getDef(collection);
      return sorted(collection, (row) => includeDeleted || !row.deletedAt).map((row) =>
        output(collection, row),
      );
    },

    async get(collection, id, { includeDeleted = false } = {}) {
      getDef(collection);
      const row = typeof id === "string" ? tables[collection].get(id) : null;
      return row && (includeDeleted || !row.deletedAt) ? output(collection, row) : null;
    },

    async create(collection, record, options) {
      return createRecord(collection, record, options);
    },

    async update(collection, id, patch, options = {}) {
      const { expectedVersion, seesPerson, actorPersonId, resetsSiteApproval } = options;
      const def = getDef(collection);
      let write = prepareWrite(def, patch, { requireAll: false });
      if (isEmptyWrite(write)) throw invalid("Nothing to update.", { reason: "empty" });
      if (collection === "people" && patch.bigId === id) throw lineageCycle();
      const current = liveRow(collection, id);
      const expected = expectedVersion ?? null;
      if (expected !== null && Number(expected) !== current.version) {
        throw versionConflict(current.version);
      }
      checkRefs(write.refs, { seesPerson, actorPersonId });
      const stored = output(collection, current);
      let merged = patch;
      if (seesPerson && touchesPeopleLinks(def, patch)) {
        merged = keepUnseenLinks(def, stored, patch, seesPerson);
        write = { ...prepareWrite(def, merged), siteApproved: write.siteApproved };
      }
      const time = iso();
      const approval = siteApprovalChange(def, {
        sent: write.siteApproved,
        stored,
        merged,
        resets: Boolean(resetsSiteApproval),
      });
      const values = {
        ...writtenValues(def, write),
        ...(approval === undefined
          ? {}
          : approvalValues(siteApprovalColumns(approval, options, approval ? time : null))),
      };
      if (collection === "people" && "bigId" in values) checkLineage(id, values.bigId);
      const next = { ...touch(current, time), ...updatedBy(options), ...values };
      checkUnique(collection, next);
      tables[collection].set(id, next);
      return output(collection, next);
    },

    async softDelete(collection, id, options = {}) {
      getDef(collection);
      const next = {
        ...touch(liveRow(collection, id)),
        ...updatedBy(options),
        ...(collection === "people" ? approvalValues(siteApprovalColumns(false)) : {}),
        deletedAt: iso(),
      };
      tables[collection].set(id, next);
      return output(collection, next);
    },

    // Restoring a live record changes nothing and returns it.
    async restore(collection, id, options = {}) {
      getDef(collection);
      const row = tables[collection].get(id);
      if (!row) throw recordNotFound(collection, id);
      if (!row.deletedAt) return output(collection, row);
      const next = { ...touch(row), ...updatedBy(options), deletedAt: null };
      checkUnique(collection, next);
      tables[collection].set(id, next);
      return output(collection, next);
    },

    // Most recently deleted first.
    async listDeleted() {
      return Object.fromEntries(
        COLLECTIONS.map((collection) => [
          collection,
          [...tables[collection].values()]
            .filter((row) => row.deletedAt)
            .sort(byDeleted)
            .map((row) => output(collection, row)),
        ]),
      );
    },
  };

  const people = {
    // Email first; hidden people still match, deleted people and enriched values never do.
    async findForSignIn({ email, netid } = {}) {
      const attempts = [
        ["email", email],
        ["netid", netid],
      ].filter(([, value]) => typeof value === "string" && value.trim() !== "");
      for (const [field, value] of attempts) {
        const wanted = value.trim().toLowerCase();
        const [person] = sorted(
          "people",
          (row) =>
            !row.deletedAt &&
            typeof row[field] === "string" &&
            row[field].toLowerCase() === wanted &&
            !(row.enrichedFields ?? []).includes(field),
        );
        if (person) return { person: output("people", person), matchedOn: field };
      }
      return null;
    },

    async setReviewed(personId, options) {
      return reviewPerson(personId, options);
    },

    // The semester update (lib/store/semester.js). Synchronous from the read of the last run
    // to its write, so two runs at once can't both apply a day, as the row lock does there.
    async semesterUpdate(today) {
      if (!isDay(today)) throw new Error("today is a YYYY-MM-DD day");
      if (failSemester) throw new Error("semester update failed");
      const idle = { ran: false, first: false, alumniIds: [], activeIds: [], dates: [] };
      const lastRun = semesterState.lastRun;
      if (isDay(lastRun) && lastRun >= today) return idle;
      semesterState.lastRun = today;
      const live = sorted("people", (row) => !row.deletedAt);
      const plan = planSemester({
        people: live.map((row) => ({
          id: row.id,
          status: row.status,
          gradYear: row.gradYear ?? null,
          pledgeClass: row.pledgeClass ?? null,
        })),
        classes: sorted("classes", (row) => !row.deletedAt),
        lastRun,
        today,
      });
      if (plan.first) return { ...idle, ran: true, first: true };
      const author = {
        updatedBy: SEMESTER_ACTOR,
        updatedByPersonId: null,
        updatedByAccountId: null,
      };
      const move = (ids, status, allowed, extra = {}) =>
        ids
          .filter((id) => {
            const row = tables.people.get(id);
            return row && !row.deletedAt && allowed.includes(row.status);
          })
          .map((id) => {
            const row = tables.people.get(id);
            tables.people.set(id, { ...touch(row), ...author, ...extra, status });
            return id;
          })
          .sort();
      const activeIds = move(plan.activeIds, "active", ["new_member"]);
      const alumniIds = move(
        plan.alumniIds,
        "alumni",
        CURRENT_STATUSES,
        approvalValues(siteApprovalColumns(false)),
      );
      const result = { ran: true, first: false, alumniIds, activeIds, dates: plan.dates };
      if (alumniIds.length + activeIds.length > 0) {
        const entry = semesterAuditEntry(result);
        state.auditIds += 1;
        state.auditLog.push({
          id: state.auditIds,
          at: iso(),
          accountId: null,
          role: null,
          recordId: null,
          ipHash: null,
          ...entry,
        });
      }
      return result;
    },

    // Every live person's id and hidden flag, oldest first.
    async visibility() {
      return sorted("people", (row) => !row.deletedAt).map((row) => ({
        id: row.id,
        hidden: row.hidden === true,
      }));
    },
  };

  // The forest over live people: someone whose big is missing or deleted starts a tree.
  async function lineage() {
    const live = new Map(sorted("people", (row) => !row.deletedAt).map((row) => [row.id, row]));
    const littles = new Map();
    for (const row of live.values()) {
      if (row.bigId && live.has(row.bigId)) {
        littles.set(row.bigId, [...(littles.get(row.bigId) ?? []), row]);
      }
    }
    const queue = [...live.values()]
      .filter((row) => !row.bigId || !live.has(row.bigId))
      .map((row) => ({ id: row.id, bigId: null, depth: 0, rootId: row.id }));
    const rows = [];
    while (queue.length > 0) {
      const node = queue.shift();
      rows.push(node);
      for (const little of littles.get(node.id) ?? []) {
        queue.push({ id: little.id, bigId: node.id, depth: node.depth + 1, rootId: node.rootId });
      }
    }
    return rows.sort((a, b) => a.depth - b.depth || compare(a.id, b.id));
  }

  // Import: the same plan and errors as transfer.js, applied to the maps -------------------

  function guarded(collection, id, work) {
    try {
      return work();
    } catch (error) {
      throw importError(error, collection, id);
    }
  }

  // Present keys are written; on an existing record the absent ones stay as they are. The
  // importer is the author of its changes, and of a new record the file names no author for.
  function writeImported(def, row, { exists, author }) {
    const time = iso();
    const approval =
      row.siteApproved === undefined
        ? {}
        : approvalValues(siteApprovalColumns(row.siteApproved, author, time));
    const values = { ...writtenValues(def, { columns: row.columns }), ...approval };
    const system = systemValues(importedSystem(row, time), { exists });
    if (exists) {
      const current = tables[def.collection].get(row.id);
      const next = { ...touch(current, time), ...updatedBy(author), ...system, ...values };
      checkUnique(def.collection, next);
      tables[def.collection].set(row.id, next);
      return;
    }
    prepareWrite(def, row.fields, { requireAll: true });
    const fromFile = Object.hasOwn(system, "createdBy")
      ? { createdByPersonId: null, createdByAccountId: null, ...system }
      : system;
    insert(def, row.id, values, { ...author, system: fromFile, time });
  }

  // Records deleted here are skipped, as in transfer.js.
  function importRows(def, rows, author) {
    const table = tables[def.collection];
    const existing = new Set(rows.map((row) => row.id).filter((id) => table.has(id)));
    const written = rows.filter((row) => !table.get(row.id)?.deletedAt);
    for (const row of written) {
      guarded(def.collection, row.id, () =>
        writeImported(def, row, { exists: existing.has(row.id), author }),
      );
    }
    try {
      checkRefs(
        written.flatMap((row) => row.refs),
        { allowDeleted: true },
      );
    } catch (error) {
      throw importError(error, def.collection, error.details?.id);
    }
    for (const row of written) {
      const joined = writtenValues(def, { joins: row.joins });
      table.set(row.id, { ...table.get(row.id), ...joined });
    }
    const inserted = written.filter((row) => !existing.has(row.id)).length;
    const counts = {
      inserted,
      updated: written.length - inserted,
      skipped: rows.length - written.length,
    };
    return { counts, written };
  }

  // Unhooks every big that changes, then sets the new ones, so the file's order can't make a
  // passing loop. Each change is an update of its own, as in Postgres.
  function importBigs(rows) {
    const moves = rows.filter((row) => row.bigId !== undefined);
    const refs = moves
      .filter((row) => row.bigId !== null)
      .map((row) => ({ field: "bigId", of: "people", ids: [row.bigId], id: row.id }));
    try {
      checkRefs(refs, { allowDeleted: true });
    } catch (error) {
      throw importError(error, "people", error.details?.id);
    }
    for (const move of moves) {
      const current = tables.people.get(move.id);
      const bigId = current.bigId ?? null;
      if (bigId !== null && bigId !== move.bigId) {
        tables.people.set(move.id, { ...touch(current), bigId: null });
      }
    }
    for (const move of moves.filter((row) => row.bigId !== null)) {
      guarded("people", move.id, () => {
        const current = tables.people.get(move.id);
        if ((current.bigId ?? null) === move.bigId) return;
        checkLineage(move.id, move.bigId);
        tables.people.set(move.id, { ...touch(current), bigId: move.bigId });
      });
    }
  }

  const transfer = {
    // One transaction in Postgres: here, any error puts the saved tables back.
    async importCollections(collections, author = {}) {
      const plan = planImport(collections);
      const saved = clone(tables);
      try {
        const counts = Object.fromEntries(
          COLLECTIONS.map((collection) => [collection, { inserted: 0, updated: 0, skipped: 0 }]),
        );
        for (const collection of IMPORT_ORDER) {
          if (plan[collection].length === 0) continue;
          const result = importRows(DEFS[collection], plan[collection], author);
          counts[collection] = result.counts;
          if (collection === "people") importBigs(result.written);
        }
        return counts;
      } catch (error) {
        tables = saved;
        throw error;
      }
    },

    async exportAll() {
      return {
        exportedAt: iso(),
        collections: Object.fromEntries(
          COLLECTIONS.map((collection) => [
            collection,
            sorted(collection).map((row) => output(collection, row)),
          ]),
        ),
      };
    },
  };

  const state = {
    accounts,
    invites: new Map(),
    settings: new Map(),
    auditLog: [],
    auditIds: 0,
    photos: new Map(),
    limits: new Map(),
    iso,
    now,
    checkLivePerson,
    isLivePerson: (id) => Boolean(id && tables.people.get(id) && !tables.people.get(id).deletedAt),
    createPerson: (record, options) => createRecord("people", record, options),
    reviewPerson,
    photoInUse: (id) =>
      COLLECTIONS.some((collection) =>
        [...tables[collection].values()].some((row) =>
          PHOTO_FIELDS[collection].some((field) => row[field] === `upload:${id}`),
        ),
      ),
    // A live record links the photo.
    photoLinked: (id) =>
      COLLECTIONS.some((collection) =>
        [...tables[collection].values()].some(
          (row) =>
            !row.deletedAt &&
            PHOTO_FIELDS[collection].some((field) => row[field] === `upload:${id}`),
        ),
      ),
    // Any person, live, hidden or deleted, has the photo as theirs.
    personPhoto: (id) => [...tables.people.values()].some((row) => row.photo === `upload:${id}`),
    // A live record uses the photo, and a viewer whose person is personId may see it, and no
    // person they can't see (hidden and not theirs, or deleted) has it as their photo.
    photoShown: (id, personId) =>
      COLLECTIONS.some((collection) =>
        [...tables[collection].values()].some(
          (row) =>
            !row.deletedAt &&
            (collection !== "people" || row.hidden !== true || row.id === personId) &&
            PHOTO_FIELDS[collection].some((field) => row[field] === `upload:${id}`),
        ),
      ) &&
      ![...tables.people.values()].some(
        (row) =>
          row.photo === `upload:${id}` &&
          (Boolean(row.deletedAt) || (row.hidden === true && row.id !== personId)),
      ),
  };

  return {
    ...records,
    ...transfer,
    lineage,
    people,
    ...supportMethods(state),

    async ping() {
      return { ok: true, serverTime: iso() };
    },

    // Test controls for the semester update: the stored last day, and failing runs.
    semesterTest: {
      get lastRun() {
        return semesterState.lastRun;
      },
      set lastRun(day) {
        semesterState.lastRun = day;
      },
      fail(value = true) {
        failSemester = value;
      },
    },

    async close() {},
  };
}
