// An in-memory stand-in for lib/store (Postgres) with the store contract the API layer uses:
// the same record shapes, StoreError codes, version conflicts, reference and lineage checks, and
// invite consumption that can never pass max_uses. Records are copied in and out, so a handler
// can't change stored data by mutating what it got back.
import { COLLECTIONS, SCHEMA } from "../../lib/schema.js";

export class StoreError extends Error {
  constructor(code, message = code, details = undefined) {
    super(message);
    this.name = "StoreError";
    this.code = code;
    this.details = details;
  }
}

const LIST_TYPES = new Set(["urls", "enumList", "tags", "refs", "objects", "sources"]);
const UNIQUE = { people: ["email", "netid"], classes: ["name"] };
const IMPORT_ORDER = [
  "classes",
  "people",
  "contacts",
  "ventures",
  "interactions",
  "competitions",
  "resources",
];
const ACCOUNT_FIELDS = [
  "googleSub",
  "email",
  "emailVerified",
  "name",
  "pictureUrl",
  "personId",
  "role",
  "status",
  "verifiedVia",
  "requestNote",
];
const ACCOUNT_CHECKS = {
  role: ["member", "admin"],
  status: ["pending", "active", "disabled"],
  verifiedVia: [null, "roster_email", "roster_netid", "invite", "admin"],
};
const SETTINGS_KEYS = ["announcement", "passwordHash", "adminPasswordHash", "sessionEpoch"];
const PHOTO_TYPES = ["image/webp", "image/jpeg", "image/png"];

const clone = (value) => structuredClone(value);

function emptyFor(spec) {
  if (LIST_TYPES.has(spec.type)) return [];
  return spec.type === "bool" ? false : null;
}

function byCreated(a, b) {
  if (a.createdAt !== b.createdAt) return a.createdAt < b.createdAt ? -1 : 1;
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
}

// Every ref a record holds: [{ field, of, ids }], refs inside objects (placements) included and
// reported under the top-level field.
function refsOf(fields, record, field = null) {
  const found = [];
  for (const [name, spec] of Object.entries(fields)) {
    const value = record?.[name];
    const label = field ?? name;
    if (spec.type === "ref" && value) found.push({ field: label, of: spec.of, ids: [value] });
    if (spec.type === "refs" && value?.length)
      found.push({ field: label, of: spec.of, ids: value });
    if (spec.type === "objects") {
      for (const item of value ?? []) found.push(...refsOf(spec.fields, item, label));
    }
  }
  return found;
}

export function createMemoryStore({ now = () => new Date() } = {}) {
  const tables = Object.fromEntries(COLLECTIONS.map((collection) => [collection, new Map()]));
  const accounts = new Map();
  const invites = new Map();
  const photos = new Map();
  const auditLog = [];
  const limits = new Map();
  const settings = {
    announcement: "",
    passwordHash: null,
    adminPasswordHash: null,
    sessionEpoch: 0,
  };
  let sequence = 0;

  const iso = () => now().toISOString();
  const nextId = (prefix) => `${prefix}_${String((sequence += 1)).padStart(10, "0")}`;
  const isLive = (collection, id) => {
    const row = tables[collection].get(id);
    return Boolean(row && !row.deletedAt);
  };

  function output(collection, row) {
    const record = clone(row);
    if (collection === "people") {
      record.claimed = [...accounts.values()].some(
        (account) => account.personId === row.id && account.status === "active",
      );
    }
    return record;
  }

  function assertKnownKeys(collection, input, extra = []) {
    const fields = SCHEMA[collection].fields;
    const unknown = Object.keys(input).filter(
      (key) => !Object.hasOwn(fields, key) && !extra.includes(key),
    );
    if (unknown.length > 0) {
      const details = { fields: Object.fromEntries(unknown.map((key) => [key, "unknown field"])) };
      throw new StoreError("invalid", "unknown fields", details);
    }
  }

  function checkRefs(collection, record) {
    for (const { field, of, ids } of refsOf(SCHEMA[collection].fields, record)) {
      const missing = ids.filter((id) => !isLive(of, id));
      if (missing.length > 0) {
        throw new StoreError("invalid_ref", `unknown ${field}`, { field, ids: missing });
      }
    }
  }

  function checkUnique(collection, row) {
    const key = (value) => (collection === "people" ? String(value).toLowerCase() : value);
    for (const field of UNIQUE[collection] ?? []) {
      if (row[field] === null || row[field] === undefined) continue;
      const clash = [...tables[collection].values()].some(
        (other) =>
          other.id !== row.id &&
          !other.deletedAt &&
          other[field] !== null &&
          key(other[field]) === key(row[field]),
      );
      if (clash) throw new StoreError("conflict", `${field} already used`, { field });
    }
  }

  function checkLineage(row) {
    if (!row.bigId) return;
    const cycle = () => new StoreError("lineage_cycle", "lineage_cycle", { field: "bigId" });
    if (row.bigId === row.id) throw cycle();
    const seen = new Set();
    let current = tables.people.get(row.bigId);
    while (current && !seen.has(current.id)) {
      if (current.bigId === row.id) throw cycle();
      seen.add(current.id);
      current = current.bigId ? tables.people.get(current.bigId) : null;
    }
  }

  function checkRow(collection, row, changed) {
    const fields = SCHEMA[collection].fields;
    const subset = Object.fromEntries(
      Object.keys(changed)
        .filter((key) => Object.hasOwn(fields, key))
        .map((key) => [key, row[key]]),
    );
    checkRefs(collection, subset);
    checkUnique(collection, row);
    if (collection === "people") checkLineage(row);
  }

  function schemaValues(collection, record, base = {}) {
    const values = {};
    for (const [name, spec] of Object.entries(SCHEMA[collection].fields)) {
      const given = record[name];
      if (given === undefined) values[name] = name in base ? base[name] : emptyFor(spec);
      else values[name] = given === "" ? null : clone(given);
    }
    return values;
  }

  function newRow(collection, record, actor) {
    const time = iso();
    const row = {
      id: record.id,
      ...schemaValues(collection, record),
      createdAt: time,
      updatedAt: time,
      createdBy: actor ?? null,
      updatedBy: actor ?? null,
      deletedAt: null,
      version: 1,
    };
    if (collection === "people") {
      row.reviewedAt = null;
      row.enrichedFields = clone(record.enrichedFields ?? []);
    }
    return row;
  }

  function touch(row, actor) {
    return { ...row, updatedAt: iso(), updatedBy: actor ?? null, version: row.version + 1 };
  }

  function liveRow(collection, id) {
    const row = tables[collection].get(id);
    if (!row || row.deletedAt) throw new StoreError("not_found", "not found");
    return row;
  }

  // Accounts

  function checkAccount(account) {
    for (const [field, allowed] of Object.entries(ACCOUNT_CHECKS)) {
      if (!allowed.includes(account[field])) {
        throw new StoreError("invalid", `bad ${field}`, { field });
      }
    }
    if (account.personId && !tables.people.has(account.personId)) {
      throw new StoreError("invalid_ref", "unknown person", {
        field: "personId",
        ids: [account.personId],
      });
    }
    const clash = (field) =>
      [...accounts.values()].some(
        (other) => other.id !== account.id && account[field] && other[field] === account[field],
      );
    if (clash("googleSub")) throw new StoreError("conflict", "sub taken", { field: "googleSub" });
    if (clash("personId")) throw new StoreError("conflict", "linked", { field: "personId" });
  }

  function assertAccountKeys(input) {
    const unknown = Object.keys(input).filter((key) => !ACCOUNT_FIELDS.includes(key));
    if (unknown.length > 0)
      throw new StoreError("invalid", "unknown fields", { field: unknown[0] });
  }

  function saveAccount(account) {
    checkAccount(account);
    accounts.set(account.id, account);
    return clone(account);
  }

  function findAccount(predicate) {
    const account = [...accounts.values()].find(predicate);
    return account ? clone(account) : null;
  }

  // Invites

  const publicInvite = (invite) => {
    const out = clone(invite);
    delete out.tokenHash;
    return out;
  };

  const usable = (invite) =>
    !invite.revokedAt && new Date(invite.expiresAt) > now() && invite.uses < invite.maxUses;

  // Import

  function importRows(collection, records, actor) {
    let inserted = 0;
    let updated = 0;
    const extra = collection === "people" ? ["id", "enrichedFields"] : ["id"];
    for (const record of records) {
      assertKnownKeys(collection, record, extra);
      const values = collection === "people" ? { ...record, bigId: null } : record;
      const existing = tables[collection].get(record.id);
      if (existing) {
        const row = { ...touch(existing, actor), ...schemaValues(collection, values) };
        if (collection === "people") row.enrichedFields = clone(record.enrichedFields ?? []);
        tables[collection].set(record.id, row);
        updated += 1;
      } else {
        tables[collection].set(record.id, newRow(collection, values, actor));
        inserted += 1;
      }
    }
    return { inserted, updated };
  }

  function linkImportedBigs(people) {
    for (const record of people) {
      const row = tables.people.get(record.id);
      tables.people.set(record.id, { ...row, bigId: record.bigId ?? null });
    }
    for (const record of people) checkLineage(tables.people.get(record.id));
  }

  function checkImported(collections) {
    for (const collection of IMPORT_ORDER) {
      for (const record of collections[collection] ?? []) {
        const row = tables[collection].get(record.id);
        checkRefs(collection, row);
        checkUnique(collection, row);
      }
    }
  }

  return {
    async ping() {
      return { ok: true, serverTime: iso() };
    },
    async close() {},

    async list(collection, { includeDeleted = false } = {}) {
      return [...tables[collection].values()]
        .filter((row) => includeDeleted || !row.deletedAt)
        .sort(byCreated)
        .map((row) => output(collection, row));
    },

    async get(collection, id, { includeDeleted = false } = {}) {
      const row = tables[collection].get(id);
      return row && (includeDeleted || !row.deletedAt) ? output(collection, row) : null;
    },

    async create(collection, record, { actor } = {}) {
      assertKnownKeys(collection, record, ["id"]);
      if (tables[collection].has(record.id)) {
        throw new StoreError("conflict", "id taken", { field: "id" });
      }
      const row = newRow(collection, record, actor);
      checkRow(collection, row, row);
      tables[collection].set(row.id, row);
      return output(collection, row);
    },

    async update(collection, id, patch, { actor, expectedVersion } = {}) {
      const current = liveRow(collection, id);
      if (expectedVersion !== undefined && expectedVersion !== current.version) {
        throw new StoreError("version_conflict", "version conflict", {
          currentVersion: current.version,
        });
      }
      assertKnownKeys(collection, patch);
      const next = { ...touch(current, actor), ...schemaValues(collection, patch, current) };
      checkRow(collection, next, patch);
      tables[collection].set(id, next);
      return output(collection, next);
    },

    async softDelete(collection, id, { actor } = {}) {
      const next = { ...touch(liveRow(collection, id), actor), deletedAt: iso() };
      tables[collection].set(id, next);
      return output(collection, next);
    },

    async restore(collection, id, { actor } = {}) {
      const row = tables[collection].get(id);
      if (!row) throw new StoreError("not_found", "not found");
      if (!row.deletedAt) return output(collection, row);
      const next = { ...touch(row, actor), deletedAt: null };
      checkUnique(collection, next);
      tables[collection].set(id, next);
      return output(collection, next);
    },

    async listDeleted() {
      return Object.fromEntries(
        COLLECTIONS.map((collection) => [
          collection,
          [...tables[collection].values()]
            .filter((row) => row.deletedAt)
            .sort(byCreated)
            .map((row) => output(collection, row)),
        ]),
      );
    },

    people: {
      async findForSignIn({ email, netid }) {
        const live = [...tables.people.values()].filter((row) => !row.deletedAt);
        const same = (a, b) => Boolean(a && b) && a.toLowerCase() === b.toLowerCase();
        const byEmail = live.find((row) => same(row.email, email));
        if (byEmail) return { person: output("people", byEmail), matchedOn: "email" };
        const byNetid = live.find((row) => same(row.netid, netid));
        return byNetid ? { person: output("people", byNetid), matchedOn: "netid" } : null;
      },

      async setReviewed(personId, { actor } = {}) {
        const next = {
          ...touch(liveRow("people", personId), actor),
          reviewedAt: iso(),
          enrichedFields: [],
        };
        tables.people.set(personId, next);
        return output("people", next);
      },
    },

    accounts: {
      async findByGoogleSub(sub) {
        return findAccount((account) => account.googleSub === sub);
      },

      async get(id) {
        return findAccount((account) => account.id === id);
      },

      async getByPersonId(personId) {
        return findAccount((account) => account.personId === personId);
      },

      async create(fields) {
        assertAccountKeys(fields);
        const time = iso();
        return saveAccount({
          id: nextId("a"),
          googleSub: fields.googleSub,
          email: fields.email,
          emailVerified: Boolean(fields.emailVerified),
          name: fields.name ?? null,
          pictureUrl: fields.pictureUrl ?? null,
          personId: fields.personId ?? null,
          role: fields.role ?? "member",
          status: fields.status ?? "pending",
          verifiedVia: fields.verifiedVia ?? null,
          requestNote: fields.requestNote ?? null,
          createdAt: time,
          updatedAt: time,
          lastLoginAt: null,
          version: 1,
        });
      },

      async update(id, patch, { expectedVersion } = {}) {
        const current = accounts.get(id);
        if (!current) throw new StoreError("not_found", "not found");
        if (expectedVersion !== undefined && expectedVersion !== current.version) {
          throw new StoreError("version_conflict", "version conflict", {
            currentVersion: current.version,
          });
        }
        assertAccountKeys(patch);
        const next = {
          ...current,
          ...clone(patch),
          updatedAt: iso(),
          version: current.version + 1,
        };
        return saveAccount(next);
      },

      async list({ status } = {}) {
        return [...accounts.values()]
          .filter((account) => !status || account.status === status)
          .sort(byCreated)
          .map(clone);
      },

      async linkPerson(accountId, personId) {
        const current = accounts.get(accountId);
        if (!current) throw new StoreError("not_found", "not found");
        const next = { ...current, personId, updatedAt: iso(), version: current.version + 1 };
        return saveAccount(next);
      },

      async touchLogin(id) {
        const current = accounts.get(id);
        if (current) accounts.set(id, { ...current, lastLoginAt: iso() });
      },
    },

    invites: {
      async create({
        tokenHash,
        label,
        pledgeClass,
        personId,
        role,
        maxUses,
        expiresAt,
        createdBy,
      }) {
        if (!Number.isInteger(maxUses) || maxUses < 1 || maxUses > 500) {
          throw new StoreError("invalid", "bad max_uses", { field: "maxUses" });
        }
        if ([...invites.values()].some((invite) => invite.tokenHash === tokenHash)) {
          throw new StoreError("conflict", "token taken", { field: "tokenHash" });
        }
        const invite = {
          id: nextId("inv"),
          tokenHash,
          label,
          pledgeClass: pledgeClass ?? null,
          personId: personId ?? null,
          role: role ?? "member",
          maxUses,
          uses: 0,
          expiresAt: new Date(expiresAt).toISOString(),
          createdBy: createdBy ?? null,
          createdAt: iso(),
          revokedAt: null,
        };
        invites.set(invite.id, invite);
        return publicInvite(invite);
      },

      async findByTokenHash(hash) {
        const invite = [...invites.values()].find((candidate) => candidate.tokenHash === hash);
        return invite ? publicInvite(invite) : null;
      },

      // Check and increment happen with no await in between, like the single
      // UPDATE … WHERE uses < max_uses RETURNING: concurrent consumes can't pass max_uses.
      async consume(tokenHash) {
        const invite = [...invites.values()].find((candidate) => candidate.tokenHash === tokenHash);
        if (!invite || !usable(invite)) return null;
        invite.uses += 1;
        return publicInvite(invite);
      },

      async list() {
        return [...invites.values()].sort((a, b) => byCreated(b, a)).map(publicInvite);
      },

      async revoke(id) {
        const invite = invites.get(id);
        if (!invite) throw new StoreError("not_found", "not found");
        invite.revokedAt ??= iso();
        return publicInvite(invite);
      },
    },

    settings: {
      async get() {
        return { ...settings };
      },

      async set(patch) {
        const unknown = Object.keys(patch).filter((key) => !SETTINGS_KEYS.includes(key));
        if (unknown.length > 0) throw new StoreError("invalid", "unknown setting");
        Object.assign(settings, clone(patch));
        return { ...settings };
      },

      async bumpEpoch() {
        settings.sessionEpoch += 1;
        return settings.sessionEpoch;
      },
    },

    audit: {
      async append(entry) {
        auditLog.push({ id: auditLog.length + 1, at: iso(), ...clone(entry) });
      },

      async list({ limit = 200, beforeId } = {}) {
        return auditLog
          .filter((entry) => beforeId === undefined || entry.id < beforeId)
          .toReversed()
          .slice(0, limit)
          .map(clone);
      },
    },

    photos: {
      async put({ id, contentType, bytes, createdBy }) {
        if (!PHOTO_TYPES.includes(contentType)) throw new StoreError("invalid", "bad type");
        if (bytes.length < 1 || bytes.length > 1_500_000) throw new StoreError("invalid", "size");
        photos.set(id, { contentType, bytes: Buffer.from(bytes), createdBy, createdAt: iso() });
      },

      async get(id) {
        const photo = photos.get(id);
        return photo ? { contentType: photo.contentType, bytes: Buffer.from(photo.bytes) } : null;
      },
    },

    rateLimit: {
      async hit(key, { windowSeconds, max }) {
        const current = now().getTime();
        const windowMs = windowSeconds * 1000;
        const previous = limits.get(key);
        const entry =
          previous && current < previous.windowStart + windowMs
            ? { ...previous, count: previous.count + 1 }
            : { windowStart: current, count: 1 };
        limits.set(key, entry);
        const retryAfterSeconds = Math.max(
          1,
          Math.ceil((entry.windowStart + windowMs - current) / 1000),
        );
        return { allowed: entry.count <= max, count: entry.count, retryAfterSeconds };
      },

      async clear(key) {
        limits.delete(key);
      },
    },

    async lineage() {
      const live = [...tables.people.values()].filter((row) => !row.deletedAt).sort(byCreated);
      const byId = new Map(live.map((row) => [row.id, row]));
      return live.map((row) => {
        let root = row;
        let depth = 0;
        const seen = new Set([row.id]);
        while (root.bigId && byId.has(root.bigId) && !seen.has(root.bigId)) {
          root = byId.get(root.bigId);
          seen.add(root.id);
          depth += 1;
        }
        return { id: row.id, bigId: row.bigId, depth, rootId: root.id };
      });
    },

    async importCollections(collections, { actor } = {}) {
      const snapshot = Object.fromEntries(
        COLLECTIONS.map((collection) => [collection, clone(tables[collection])]),
      );
      try {
        const result = {};
        for (const collection of IMPORT_ORDER) {
          if (collections[collection]) {
            result[collection] = importRows(collection, collections[collection], actor);
          }
        }
        linkImportedBigs(collections.people ?? []);
        checkImported(collections);
        return result;
      } catch (error) {
        for (const collection of COLLECTIONS) tables[collection] = snapshot[collection];
        if (!(error instanceof StoreError)) throw error;
        throw new StoreError("invalid", error.message, error.details);
      }
    },

    async exportAll() {
      return {
        exportedAt: iso(),
        collections: Object.fromEntries(
          COLLECTIONS.map((collection) => [
            collection,
            [...tables[collection].values()].sort(byCreated).map((row) => output(collection, row)),
          ]),
        ),
      };
    },
  };
}
