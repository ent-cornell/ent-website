// The in-memory store's accounts, invites, settings, audit log, photos and rate limits. Each
// method refuses what the Postgres store (and its constraints) refuses, with the same StoreError
// code and details; see test/store/contract.test.js.
import { ACCOUNT_ID, PHOTO_ID, prefixedId } from "../../lib/ids.js";
import { LIMITS } from "../../lib/schema.js";
import { StoreError, invalid, notFound, versionConflict } from "../../lib/store/errors.js";
import { isPlainObject, optionalString, toDate, unknownKeys } from "../../lib/store/sql.js";

const clone = (value) => structuredClone(value);
const isSet = (value) => value !== null && value !== undefined;

function byCreated(a, b) {
  if (a.createdAt !== b.createdAt) return a.createdAt < b.createdAt ? -1 : 1;
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
}

function taken(field) {
  return new StoreError("conflict", "That value is already used by another record.", { field });
}

function alreadyLinked() {
  return new StoreError("conflict", "The account is already linked to a profile.", {
    field: "personId",
    reason: "already_linked",
  });
}

// Accounts --------------------------------------------------------------------------------

// The same refusals as lib/store/accounts.js.
const SWITCH_FIELDS = new Set(["googleSub", "email", "name", "pictureUrl"]);

function notActive() {
  return new StoreError("conflict", "The account isn't active.", {
    field: "status",
    reason: "not_active",
  });
}

function sameAccount(field) {
  return new StoreError("invalid", "That is the same account.", { field, reason: "same_account" });
}

function googleChanged() {
  return new StoreError("conflict", "The account moved to another Google account.", {
    field: "googleSub",
    reason: "google_changed",
  });
}

function moved() {
  return new StoreError("conflict", "That account doesn't hold that profile.", {
    field: "personId",
    reason: "moved",
  });
}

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
  "invitePledgeClass",
];
const ACCOUNT_CREATABLE = new Set(["id", ...ACCOUNT_FIELDS]);
const ACCOUNT_UPDATABLE = new Set(ACCOUNT_FIELDS.filter((key) => key !== "googleSub"));
const ACCOUNT_NOT_NULL = ["googleSub", "email", "emailVerified", "role", "status"];
const ACCOUNT_CHECKS = {
  role: ["member", "admin"],
  status: ["pending", "active", "disabled"],
  verifiedVia: ["roster_email", "roster_netid", "invite", "admin"],
};

function accountValues(input) {
  const values = {};
  for (const [key, value] of Object.entries(input)) {
    if (key === "id" || value === undefined) continue;
    const ok =
      key === "emailVerified"
        ? typeof value === "boolean"
        : value === null || typeof value === "string";
    if (!ok) throw invalid(`${key} has the wrong type.`, { field: key, reason: "type" });
    values[key] = value === "" ? null : value;
  }
  return values;
}

// A sign-in only stamps lastLoginAt; any other change bumps the version (touch_account).
function touchAccount(current, next, time) {
  const changed = ACCOUNT_FIELDS.some((key) => next[key] !== current[key]);
  return changed ? { ...next, updatedAt: time, version: current.version + 1 } : next;
}

function accountMethods(state) {
  const { accounts, iso, checkLivePerson, isLivePerson, createPerson, reviewPerson } = state;

  // In Postgres's order: NOT NULL, then CHECK constraints, then unique indexes.
  function checkRow(row, { isNew = false } = {}) {
    for (const key of ACCOUNT_NOT_NULL) {
      if (row[key] === null) throw invalid("A required value is missing.", { field: key });
    }
    if (typeof row.id !== "string" || !ACCOUNT_ID.test(row.id)) {
      throw invalid("A value is out of range.", { field: "id" });
    }
    for (const [key, allowed] of Object.entries(ACCOUNT_CHECKS)) {
      if (row[key] !== null && !allowed.includes(row[key])) {
        throw invalid("A value is out of range.", { field: key });
      }
    }
    if (isNew && accounts.has(row.id)) throw taken("id");
    for (const field of ["googleSub", "personId"]) {
      const clash = [...accounts.values()].some(
        (other) => other.id !== row.id && row[field] && other[field] === row[field],
      );
      if (clash) throw taken(field);
    }
  }

  function save(row, options) {
    checkRow(row, options);
    accounts.set(row.id, row);
    return clone(row);
  }

  function find(predicate) {
    const account = [...accounts.values()].find(predicate);
    return account ? clone(account) : null;
  }

  function existing(id) {
    const account = accounts.get(id);
    if (!account) throw notFound("account", id);
    return account;
  }

  return {
    async get(id) {
      return find((account) => account.id === id);
    },

    async findByGoogleSub(sub) {
      return find((account) => isSet(sub) && account.googleSub === sub);
    },

    async getByPersonId(personId) {
      return find((account) => isSet(personId) && account.personId === personId);
    },

    async create(fields = {}) {
      if (!isPlainObject(fields)) throw invalid("Expected account fields.", {});
      const unknown = unknownKeys(fields, ACCOUNT_CREATABLE);
      if (unknown.length > 0) throw invalid("Unknown fields.", { fields: unknown });
      const input = { role: "member", status: "pending", ...fields };
      const missing = ["googleSub", "email", "emailVerified"].filter(
        (key) => input[key] === undefined || input[key] === null || input[key] === "",
      );
      if (missing.length > 0) throw invalid("Required fields are empty.", { fields: missing });
      const id = input.id ?? prefixedId("a");
      const values = accountValues(input);
      checkLivePerson(values.personId);
      const time = iso();
      const blank = Object.fromEntries(ACCOUNT_FIELDS.map((key) => [key, null]));
      const row = { id, ...blank, ...values, createdAt: time, updatedAt: time };
      return save({ ...row, lastLoginAt: null, version: 1 }, { isNew: true });
    },

    async update(id, patch, { expectedVersion, expectedGoogleSub } = {}) {
      if (!isPlainObject(patch)) throw invalid("Expected account fields.", {});
      const unknown = unknownKeys(patch, ACCOUNT_UPDATABLE);
      if (unknown.length > 0) throw invalid("Unknown fields.", { fields: unknown });
      const values = accountValues(patch);
      if (Object.keys(values).length === 0)
        throw invalid("Nothing to update.", { reason: "empty" });
      const current = existing(id);
      const expected = expectedVersion ?? null;
      if (expected !== null && Number(expected) !== current.version) {
        throw versionConflict(current.version);
      }
      if (expectedGoogleSub !== undefined && current.googleSub !== expectedGoogleSub) {
        throw googleChanged();
      }
      checkLivePerson(patch.personId);
      return save(touchAccount(current, { ...current, ...values }, iso()));
    },

    async list({ status } = {}) {
      return [...accounts.values()]
        .filter((account) => !isSet(status) || account.status === status)
        .sort(byCreated)
        .map(clone);
    },

    async linkPerson(accountId, personId, { replace = false } = {}) {
      const current = existing(accountId);
      if (personId) {
        const swaps = current.personId !== personId && isLivePerson(current.personId);
        if (swaps && !replace) throw alreadyLinked();
        checkLivePerson(personId);
        const holder = [...accounts.values()].find(
          (other) => other.personId === personId && other.id !== accountId,
        );
        if (holder) {
          throw new StoreError("conflict", "Another account is already linked to that person.", {
            field: "personId",
            accountId: holder.id,
          });
        }
      }
      return save(touchAccount(current, { ...current, personId: personId ?? null }, iso()));
    },

    // One transaction in Postgres; nothing here awaits, so two at once can't both pass.
    async createProfile(accountId, record, options = {}) {
      const current = existing(accountId);
      if (isLivePerson(current.personId)) throw alreadyLinked();
      const authored = { ...options, actorAccountId: accountId };
      const person = createPerson(record, authored);
      const account = save(touchAccount(current, { ...current, personId: person.id }, iso()));
      return { account, person: reviewPerson(person.id, authored) };
    },

    // Nothing awaited between the checks and the write, like the store's transaction that
    // holds the account row.
    async activateFromRoster(accountId, { personId, verifiedVia }) {
      const current = accounts.get(accountId);
      const status = current?.status ?? null;
      if (status !== "pending") return { status, account: null };
      const swaps = current.personId !== personId && isLivePerson(current.personId);
      const holder = [...accounts.values()].some(
        (other) => other.personId === personId && other.id !== accountId,
      );
      if (swaps || !isLivePerson(personId) || holder) return { status, account: null };
      const next = { ...current, personId, status: "active", verifiedVia };
      return { status, account: save(touchAccount(current, next, iso())) };
    },

    async switchGoogle(accountId, fields = {}) {
      if (!isPlainObject(fields)) throw invalid("Expected Google account fields.", {});
      const unknown = unknownKeys(fields, SWITCH_FIELDS);
      if (unknown.length > 0) throw invalid("Unknown fields.", { fields: unknown });
      const { googleSub, email } = fields;
      if (typeof googleSub !== "string" || !googleSub || typeof email !== "string" || !email) {
        throw invalid("Required fields are empty.", { fields: ["googleSub", "email"] });
      }
      const values = accountValues({
        googleSub,
        email,
        emailVerified: true,
        name: fields.name ?? null,
        pictureUrl: fields.pictureUrl ?? null,
      });
      const current = existing(accountId);
      if (current.status !== "active") throw notActive();
      if (current.googleSub === googleSub) throw sameAccount("googleSub");
      if ([...accounts.values()].some((other) => other.googleSub === googleSub)) {
        throw taken("googleSub");
      }
      return save(touchAccount(current, { ...current, ...values }, iso()));
    },

    async moveProfile({ fromAccountId, toAccountId, personId } = {}) {
      if (fromAccountId === toAccountId) throw sameAccount("fromAccountId");
      const from = existing(fromAccountId);
      const to = existing(toAccountId);
      if (!personId || from.personId !== personId) throw moved();
      checkLivePerson(personId);
      if (to.status === "disabled") throw notActive();
      if (isLivePerson(to.personId)) throw alreadyLinked();
      const time = iso();
      const left = save(touchAccount(from, { ...from, personId: null, status: "disabled" }, time));
      const next = {
        ...to,
        personId,
        status: "active",
        verifiedVia: to.verifiedVia ?? "admin",
      };
      return { from: left, to: save(touchAccount(to, next, time)) };
    },

    async touchLogin(id) {
      const next = { ...existing(id), lastLoginAt: iso() };
      accounts.set(id, next);
      return clone(next);
    },
  };
}

// Invites ---------------------------------------------------------------------------------

const INVITE_CREATABLE = new Set([
  "tokenHash",
  "codeHash",
  "label",
  "pledgeClass",
  "personId",
  "role",
  "maxUses",
  "expiresAt",
  "createdBy",
  "createdByAccountId",
]);
const TOKEN_HASH = /^[0-9a-f]{64}$/;

function inviteValues(fields) {
  const { tokenHash, label, maxUses = 1, role = "member" } = fields;
  if (typeof tokenHash !== "string" || !TOKEN_HASH.test(tokenHash)) {
    throw invalid("tokenHash is the sha256 hex of the token.", { field: "tokenHash" });
  }
  const codeHash = fields.codeHash ?? null;
  if (codeHash !== null) {
    if (typeof codeHash !== "string" || !TOKEN_HASH.test(codeHash)) {
      throw invalid("codeHash is the keyed hash of the code.", { field: "codeHash" });
    }
    if (role !== "member") throw invalid("Only a member invite has a code.", { field: "codeHash" });
  }
  if (typeof label !== "string" || label.trim() === "") {
    throw invalid("An invite needs a label.", { field: "label" });
  }
  if (!Number.isInteger(maxUses)) throw invalid("maxUses is a whole number.", { field: "maxUses" });
  const expiresAt = toDate(fields.expiresAt);
  if (!expiresAt) throw invalid("expiresAt is a date.", { field: "expiresAt" });
  const values = {
    tokenHash,
    codeHash,
    label,
    role,
    maxUses,
    expiresAt: expiresAt.toISOString(),
  };
  for (const key of ["pledgeClass", "personId", "createdBy", "createdByAccountId"]) {
    const value = optionalString(fields[key]);
    if (value === undefined) throw invalid(`${key} has the wrong type.`, { field: key });
    values[key] = value;
  }
  return values;
}

function inviteMethods(state) {
  const { invites, accounts, iso, now, checkLivePerson, isLivePerson } = state;

  // The same columns as the store's, with valid worked out on the store's clock.
  function output(invite) {
    const valid =
      invite.revokedAt === null &&
      new Date(invite.expiresAt) > now() &&
      invite.uses < invite.maxUses;
    return {
      id: invite.id,
      label: invite.label,
      pledgeClass: invite.pledgeClass,
      personId: invite.personId,
      role: invite.role,
      maxUses: invite.maxUses,
      uses: invite.uses,
      expiresAt: invite.expiresAt,
      createdBy: invite.createdBy,
      createdByAccountId: invite.createdByAccountId,
      createdAt: invite.createdAt,
      revokedAt: invite.revokedAt,
      hasCode: invite.codeHash !== null,
      valid,
    };
  }

  const byToken = (hash) => [...invites.values()].find((invite) => invite.tokenHash === hash);
  const byCode = (hash) =>
    hash ? [...invites.values()].find((invite) => invite.codeHash === hash) : undefined;

  // Check and increment with no await in between, like the single UPDATE … WHERE
  // uses < max_uses RETURNING: concurrent uses can't pass maxUses.
  function takeUse(invite) {
    if (!invite || !output(invite).valid) return null;
    invite.uses += 1;
    return output(invite);
  }

  // store.invites.redeemCode and redeemLink: a use and the account's activation together, only
  // while the account is pending and the invite's person (if it names one) is free.
  function redeem(found, accountId) {
    const account = accounts.get(accountId);
    const status = account?.status ?? null;
    if (status !== "pending") return { status, invite: null, refused: null };
    if (!found || !output(found).valid) return { status, invite: null, refused: null };
    const held = [...accounts.values()].some(
      (other) => found.personId && other.personId === found.personId && other.id !== accountId,
    );
    if (held) return { status, invite: null, refused: "person_taken" };
    const invite = takeUse(found);
    const personId =
      account.personId === null && isLivePerson(found.personId) ? found.personId : account.personId;
    const next = {
      ...account,
      status: "active",
      role: invite.role,
      verifiedVia: "invite",
      invitePledgeClass: invite.pledgeClass ?? null,
      personId,
    };
    accounts.set(accountId, touchAccount(account, next, iso()));
    return { status, invite, refused: null };
  }

  return {
    async create(fields = {}) {
      if (!isPlainObject(fields)) throw invalid("Expected invite fields.", {});
      const unknown = unknownKeys(fields, INVITE_CREATABLE);
      if (unknown.length > 0) throw invalid("Unknown fields.", { fields: unknown });
      const values = inviteValues(fields);
      if (fields.personId) checkLivePerson(fields.personId);
      if (values.role === null) throw invalid("A required value is missing.", { field: "role" });
      if (values.maxUses < 1 || values.maxUses > 500) {
        throw invalid("A value is out of range.", { field: "maxUses" });
      }
      if (!["member", "admin"].includes(values.role)) {
        throw invalid("A value is out of range.", { field: "role" });
      }
      if (byToken(values.tokenHash)) throw taken("tokenHash");
      if (byCode(values.codeHash)) throw taken("codeHash");
      if (values.createdByAccountId && !accounts.has(values.createdByAccountId)) {
        throw new StoreError("invalid_ref", "A linked record does not exist.", {
          field: "createdByAccountId",
          ids: [],
        });
      }
      const invite = {
        id: prefixedId("inv"),
        ...values,
        uses: 0,
        createdAt: iso(),
        revokedAt: null,
      };
      invites.set(invite.id, invite);
      return output(invite);
    },

    async findByTokenHash(hash) {
      const invite = byToken(hash);
      return invite ? output(invite) : null;
    },

    async findByCodeHash(hash) {
      const invite = byCode(hash);
      return invite ? output(invite) : null;
    },

    async consume(hash) {
      return takeUse(byToken(hash));
    },

    async consumeByCode(hash) {
      return takeUse(byCode(hash));
    },

    // Nothing awaited between the check and the writes, like the store's transaction that
    // holds the account row.
    async redeemCode(hash, accountId) {
      return redeem(byCode(hash), accountId);
    },

    async redeemLink(hash, accountId) {
      return redeem(byToken(hash), accountId);
    },

    async list() {
      return [...invites.values()].sort((a, b) => byCreated(b, a)).map(output);
    },

    async revoke(id) {
      const invite = invites.get(id);
      if (!invite) throw notFound("invite", id);
      invite.revokedAt ??= iso();
      return output(invite);
    },

    async revokeCreatedBy(accountId) {
      const open = [...invites.values()].filter(
        (invite) => invite.createdByAccountId === accountId && output(invite).valid,
      );
      for (const invite of open) invite.revokedAt = iso();
      return open.length;
    },
  };
}

// Settings --------------------------------------------------------------------------------

const SETTING_KEYS = new Set(["announcement", "passwordHash", "adminPasswordHash", "sessionEpoch"]);

function settingsMethods({ settings }) {
  function current() {
    return {
      announcement: settings.get("announcement") ?? null,
      passwordHash: settings.get("passwordHash") ?? null,
      adminPasswordHash: settings.get("adminPasswordHash") ?? null,
      sessionEpoch: settings.get("sessionEpoch") ?? 0,
    };
  }

  return {
    async get() {
      return current();
    },

    // null or "" removes a key, which restores its default.
    async set(patch) {
      if (!isPlainObject(patch)) throw invalid("Expected settings.", {});
      const unknown = unknownKeys(patch, SETTING_KEYS);
      if (unknown.length > 0) throw invalid("Unknown settings.", { fields: unknown });
      const changes = Object.entries(patch)
        .filter(([, value]) => value !== undefined)
        .map(([name, value]) => [name, value === "" ? null : value]);
      for (const [name, value] of changes) {
        const ok =
          value === null ||
          (name === "sessionEpoch"
            ? Number.isInteger(value) && value >= 0
            : typeof value === "string");
        if (!ok) throw invalid(`${name} has the wrong type.`, { field: name, reason: "type" });
      }
      for (const [name, value] of changes) {
        if (value === null) settings.delete(name);
        else settings.set(name, value);
      }
      return current();
    },

    async bumpEpoch() {
      const epoch = (settings.get("sessionEpoch") ?? 0) + 1;
      settings.set("sessionEpoch", epoch);
      return epoch;
    },

    async rotatePassword(kind, hash) {
      const names = { brother: "passwordHash", admin: "adminPasswordHash" };
      if (!Object.hasOwn(names, kind))
        throw invalid("kind is brother or admin.", { field: "kind" });
      if (typeof hash !== "string" || hash === "") {
        throw invalid("hash has the wrong type.", { field: "hash", reason: "type" });
      }
      settings.set(names[kind], hash);
      const epoch = (settings.get("sessionEpoch") ?? 0) + 1;
      settings.set("sessionEpoch", epoch);
      return epoch;
    },
  };
}

// Audit log -------------------------------------------------------------------------------

const AUDIT_KEYS = [
  "actor",
  "accountId",
  "role",
  "action",
  "collection",
  "recordId",
  "ipHash",
  "details",
];

function auditValue(key, value) {
  if (value === null) return null;
  if (key === "details") {
    if (!isPlainObject(value)) throw invalid("details is an object.", { field: key });
    return JSON.parse(JSON.stringify(value));
  }
  if (typeof value !== "string") throw invalid(`${key} is text.`, { field: key });
  return value;
}

const AUTH_RETENTION_MS = 180 * 24 * 60 * 60 * 1000;

function auditMethods(state) {
  const { iso, now } = state;
  return {
    async append(entry) {
      if (!isPlainObject(entry)) throw invalid("Expected an audit entry.", {});
      const unknown = unknownKeys(entry, new Set(AUDIT_KEYS));
      if (unknown.length > 0) throw invalid("Unknown audit fields.", { fields: unknown });
      if (typeof entry.action !== "string" || entry.action === "") {
        throw invalid("An audit entry needs an action.", { field: "action" });
      }
      const values = AUDIT_KEYS.map((key) => [key, auditValue(key, entry[key] ?? null)]);
      const row = { id: state.auditIds + 1, at: iso(), ...Object.fromEntries(values) };
      state.auditIds = row.id;
      state.auditLog.push(row);
      if (entry.action.startsWith("auth.")) {
        const cutoff = now().getTime() - AUTH_RETENTION_MS;
        state.auditLog = state.auditLog.filter(
          (old) => !old.action.startsWith("auth.") || new Date(old.at).getTime() >= cutoff,
        );
      }
      return clone(row);
    },

    async list({ limit = 200, beforeId } = {}) {
      const size = Math.min(Math.max(Math.trunc(Number(limit)) || 200, 1), 1000);
      const before = beforeId ?? null;
      if (before !== null && !/^\d+$/.test(String(before))) {
        throw invalid("beforeId is an entry id.", { field: "beforeId" });
      }
      return state.auditLog
        .filter((entry) => before === null || entry.id < Number(before))
        .toReversed()
        .slice(0, size)
        .map(clone);
    },
  };
}

// Photos ----------------------------------------------------------------------------------

const PHOTO_TYPES = ["image/webp", "image/jpeg", "image/png"];

function toBuffer(bytes) {
  if (bytes instanceof ArrayBuffer) return Buffer.from(bytes);
  if (bytes instanceof Uint8Array) return Buffer.from(bytes.buffer, bytes.byteOffset, bytes.length);
  return null;
}

const DAY_MS = 24 * 60 * 60 * 1000;

function photoMethods({
  photos,
  accounts,
  iso,
  now,
  photoInUse,
  photoShown,
  photoLinked,
  personPhoto,
}) {
  return {
    async put({ id, contentType, bytes, createdBy, createdByAccountId } = {}) {
      if (typeof id !== "string" || !PHOTO_ID.test(id)) {
        throw invalid("A photo id is 22 base64url characters.", { field: "id" });
      }
      const buffer = toBuffer(bytes);
      if (!buffer) throw invalid("bytes is a Buffer or Uint8Array.", { field: "bytes" });
      if (buffer.length < 1 || buffer.length > LIMITS.maxPhotoBytes) {
        throw invalid("A photo is 1 byte to 1.5 MB.", { field: "bytes", reason: "size" });
      }
      if (!isSet(contentType)) {
        throw invalid("A required value is missing.", { field: "contentType" });
      }
      if (!PHOTO_TYPES.includes(contentType)) {
        throw invalid("A value is out of range.", { field: "contentType" });
      }
      if (photos.has(id)) throw taken("id");
      if (createdByAccountId && !accounts.has(createdByAccountId)) {
        throw new StoreError("invalid_ref", "A linked record does not exist.", {
          field: "createdByAccountId",
          ids: [],
        });
      }
      photos.set(id, {
        contentType,
        bytes: Buffer.from(buffer),
        createdBy: createdBy ?? null,
        createdByAccountId: createdByAccountId ?? null,
        createdAt: iso(),
      });
      return { id, contentType, size: buffer.length };
    },

    async recentUploads(accountId) {
      const since = now().getTime() - DAY_MS;
      const recent = [...photos.values()].filter(
        (photo) =>
          photo.createdByAccountId === accountId && new Date(photo.createdAt).getTime() > since,
      );
      const times = recent.map((photo) => photo.createdAt).sort();
      return {
        bytes: recent.reduce((sum, photo) => sum + photo.bytes.length, 0),
        oldestAt: times[0] ?? null,
      };
    },

    // As in photos.js: with a viewer, only a photo they uploaded or may see on a record (only
    // one they uploaded with `uploaded`), only one no live record links with `unlinked`, and
    // never a person's photo with `notPersonPhoto`.
    async get(id, viewer = null) {
      const photo = photos.get(id);
      if (!photo) return null;
      const uploaded = Boolean(viewer?.accountId) && photo.createdByAccountId === viewer.accountId;
      const shown = viewer?.uploaded
        ? uploaded
        : uploaded || photoShown(id, viewer?.personId ?? null);
      if (viewer && !shown) return null;
      if (viewer?.unlinked && photoLinked(id)) return null;
      if (viewer?.notPersonPhoto && personPhoto(id)) return null;
      return { contentType: photo.contentType, bytes: Buffer.from(photo.bytes) };
    },

    async prune() {
      const cutoff = now().getTime() - DAY_MS;
      const unused = [...photos.entries()].filter(
        ([id, photo]) => new Date(photo.createdAt).getTime() < cutoff && !photoInUse(id),
      );
      for (const [id] of unused) photos.delete(id);
      return unused.length;
    },
  };
}

// Rate limits -----------------------------------------------------------------------------

const TWO_DAYS_MS = 2 * 24 * 60 * 60 * 1000;

// The window's start in microseconds, as a string, like the Postgres store's.
const windowId = (windowStart) => String(windowStart * 1000);

function rateLimitMethods({ limits, now }) {
  function checkOptions({ windowSeconds, max } = {}) {
    if (!Number.isInteger(windowSeconds) || windowSeconds < 1 || windowSeconds > 86_400) {
      throw invalid("windowSeconds is a whole number of seconds.", { field: "windowSeconds" });
    }
    if (!Number.isInteger(max) || max < 1) {
      throw invalid("max is a whole number.", { field: "max" });
    }
  }

  return {
    async hit(key, options) {
      checkOptions(options);
      const time = now().getTime();
      const windowMs = options.windowSeconds * 1000;
      const previous = limits.get(key);
      const entry =
        previous && previous.windowStart + windowMs > time
          ? { ...previous, count: previous.count + 1 }
          : { windowStart: time, count: 1 };
      limits.set(key, entry);
      if (entry.count === 1) {
        for (const [other, { windowStart }] of limits) {
          if (windowStart < time - TWO_DAYS_MS) limits.delete(other);
        }
      }
      const allowed = entry.count <= options.max;
      const retryAfter = Math.ceil((entry.windowStart + windowMs - time) / 1000);
      return {
        allowed,
        count: entry.count,
        retryAfterSeconds: allowed ? 0 : Math.max(1, retryAfter),
        window: windowId(entry.windowStart),
      };
    },

    async refund(key, window) {
      if (typeof window !== "string" || !/^\d{1,20}$/.test(window)) {
        throw invalid("window is the window of the hit being refunded.", { field: "window" });
      }
      const entry = limits.get(key);
      if (entry && entry.count > 0 && windowId(entry.windowStart) === window) {
        limits.set(key, { ...entry, count: entry.count - 1 });
      }
    },

    async clear(key) {
      limits.delete(key);
    },
  };
}

// The non-record parts of the store over `state`: { accounts, invites, settings, auditLog,
// photos, limits, iso, now, checkLivePerson }.
export function supportMethods(state) {
  return {
    accounts: accountMethods(state),
    invites: inviteMethods(state),
    settings: settingsMethods(state),
    audit: auditMethods(state),
    photos: photoMethods(state),
    rateLimit: rateLimitMethods(state),
  };
}
