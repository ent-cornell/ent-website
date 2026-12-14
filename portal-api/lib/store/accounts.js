// Google sign-in accounts. An account may link to one person; "claimed" on a person means
// an active account links to them.
import { prefixedId } from "../ids.js";
import { StoreError, invalid, notFound, versionConflict } from "./errors.js";
import { checkRefs, readOne, recordMethods } from "./records.js";
import { insertRow, isPlainObject, iso, unknownKeys, updateRow } from "./sql.js";
import { DEFS } from "./tables.js";

// API name → [column, SQL type].
const COLUMNS = {
  googleSub: ["google_sub", "text"],
  email: ["email", "text"],
  emailVerified: ["email_verified", "boolean"],
  name: ["name", "text"],
  pictureUrl: ["picture_url", "text"],
  personId: ["person_id", "text"],
  role: ["role", "text"],
  status: ["status", "text"],
  verifiedVia: ["verified_via", "text"],
  requestNote: ["request_note", "text"],
  invitePledgeClass: ["invite_pledge_class", "text"],
};

const CREATABLE = new Set(["id", ...Object.keys(COLUMNS)]);
// The Google subject identifies the account for good; it never changes.
const UPDATABLE = new Set(Object.keys(COLUMNS).filter((key) => key !== "googleSub"));

const FIELDS = `id, google_sub as "googleSub", email, email_verified as "emailVerified",
  name, picture_url as "pictureUrl", person_id as "personId", role, status,
  verified_via as "verifiedVia", request_note as "requestNote",
  invite_pledge_class as "invitePledgeClass", created_at as "createdAt",
  updated_at as "updatedAt", last_login_at as "lastLoginAt", version`;

const SELECT = `select ${FIELDS} from accounts`;

function toAccount(row) {
  if (!row) return null;
  return {
    ...row,
    createdAt: iso(row.createdAt),
    updatedAt: iso(row.updatedAt),
    lastLoginAt: iso(row.lastLoginAt),
  };
}

// Role, status and verifiedVia values are checked by the database (CHECK constraints).
function toColumns(input) {
  return Object.entries(input)
    .filter(([key, value]) => key !== "id" && value !== undefined)
    .map(([key, value]) => {
      const [column, type] = COLUMNS[key];
      const ok =
        type === "boolean"
          ? typeof value === "boolean"
          : value === null || typeof value === "string";
      if (!ok) throw invalid(`${key} has the wrong type.`, { field: key, reason: "type" });
      return { column, type, value: value === "" ? null : value };
    });
}

async function checkPerson(db, personId) {
  if (personId) await checkRefs(db, [{ field: "personId", of: "people", ids: [personId] }]);
}

async function lockAccount(db, id) {
  const { rows } = await db.query(
    'select version, person_id as "personId", google_sub as "googleSub" from accounts where id = $1 for update',
    [id],
  );
  if (!rows[0]) throw notFound("account", id);
  return rows[0];
}

// True when the account's current link is to a live person. A link to a deleted person
// counts as none (see withLinkedPerson), so it may be replaced.
async function holdsLivePerson(db, account) {
  if (!account.personId) return false;
  const { rows } = await db.query("select 1 from people where id = $1 and deleted_at is null", [
    account.personId,
  ]);
  return rows.length > 0;
}

// switchGoogle's fields: what a verified Google ID token says about its account.
const SWITCH_FIELDS = new Set(["googleSub", "email", "name", "pictureUrl"]);

function taken(field) {
  return new StoreError("conflict", "That value is already used by another record.", { field });
}

function notActive() {
  return new StoreError("conflict", "The account isn't active.", {
    field: "status",
    reason: "not_active",
  });
}

function sameAccount(field) {
  return new StoreError("invalid", "That is the same account.", { field, reason: "same_account" });
}

// The account no longer holds the profile the move names: someone changed it meanwhile.
function moved() {
  return new StoreError("conflict", "That account doesn't hold that profile.", {
    field: "personId",
    reason: "moved",
  });
}

// The account no longer has the Google ID a sign-in found it by: it moved meanwhile.
function googleChanged() {
  return new StoreError("conflict", "The account moved to another Google account.", {
    field: "googleSub",
    reason: "google_changed",
  });
}

function alreadyLinked() {
  return new StoreError("conflict", "The account is already linked to a profile.", {
    field: "personId",
    reason: "already_linked",
  });
}

export function accountMethods(ctx) {
  async function findOne(db, where, value) {
    const { rows } = await db.query(`${SELECT} where ${where} = $1`, [value]);
    return toAccount(rows[0]);
  }

  const get = (id) => findOne(ctx, "id", id);
  const findByGoogleSub = (sub) => findOne(ctx, "google_sub", sub);
  const getByPersonId = (personId) => findOne(ctx, "person_id", personId);

  // New accounts are pending members unless the caller says otherwise.
  async function create(fields = {}) {
    if (!isPlainObject(fields)) throw invalid("Expected account fields.", {});
    const unknown = unknownKeys(fields, CREATABLE);
    if (unknown.length > 0) throw invalid("Unknown fields.", { fields: unknown });
    const input = { role: "member", status: "pending", ...fields };
    const missing = ["googleSub", "email", "emailVerified"].filter(
      (key) => input[key] === undefined || input[key] === null || input[key] === "",
    );
    if (missing.length > 0) throw invalid("Required fields are empty.", { fields: missing });
    const id = input.id ?? prefixedId("a");
    const columns = [{ column: "id", type: "text", value: id }, ...toColumns(input)];
    return ctx.transaction(async (db) => {
      await checkPerson(db, input.personId);
      await insertRow(db, "accounts", columns);
      return findOne(db, "id", id);
    });
  }

  // `expectedGoogleSub` makes the update land only while the account still has that Google
  // ID (a sign-in refreshing what Google says): otherwise a conflict, reason google_changed.
  async function update(id, patch, { expectedVersion, expectedGoogleSub } = {}) {
    if (!isPlainObject(patch)) throw invalid("Expected account fields.", {});
    const unknown = unknownKeys(patch, UPDATABLE);
    if (unknown.length > 0) throw invalid("Unknown fields.", { fields: unknown });
    const columns = toColumns(patch);
    if (columns.length === 0) throw invalid("Nothing to update.", { reason: "empty" });
    return ctx.transaction(async (db) => {
      const current = await lockAccount(db, id);
      const expected = expectedVersion ?? null;
      if (expected !== null && Number(expected) !== current.version) {
        throw versionConflict(current.version);
      }
      if (expectedGoogleSub !== undefined && current.googleSub !== expectedGoogleSub) {
        throw googleChanged();
      }
      await checkPerson(db, patch.personId);
      await updateRow(db, "accounts", id, columns);
      return findOne(db, "id", id);
    });
  }

  // Oldest first, like records; filter by status for the admin's approval queue.
  async function list({ status } = {}) {
    const { rows } = await ctx.query(
      `${SELECT} where ($1::text is null or status = $1) order by created_at, id`,
      [status ?? null],
    );
    return rows.map(toAccount);
  }

  // personId null unlinks. Linking a person someone else already holds is a conflict, with
  // that account's id in the details so an admin can find it. So is replacing the account's
  // link to another live person, unless `replace` says that is the point (an admin re-linking):
  // two sign-ins or saves racing must not swap a member's profile.
  async function linkPerson(accountId, personId, { replace = false } = {}) {
    return ctx.transaction(async (db) => {
      const current = await lockAccount(db, accountId);
      if (personId) {
        const swaps = current.personId !== personId && (await holdsLivePerson(db, current));
        if (swaps && !replace) throw alreadyLinked();
        await checkPerson(db, personId);
        const { rows } = await db.query(
          "select id from accounts where person_id = $1 and id <> $2",
          [personId, accountId],
        );
        if (rows[0]) {
          throw new StoreError("conflict", "Another account is already linked to that person.", {
            field: "personId",
            accountId: rows[0].id,
          });
        }
      }
      await db.query("update accounts set person_id = $2 where id = $1", [
        accountId,
        personId ?? null,
      ]);
      return findOne(db, "id", accountId);
    });
  }

  // A member's own new profile, in one transaction that holds the account row: the person is
  // created, linked and marked reviewed (the member wrote it), or nothing is. Two tabs saving at
  // once can't both make one: the second waits for the lock, then finds the link. options as
  // for create in records.js; the account is the author.
  async function createProfile(accountId, record, options = {}) {
    const authored = { ...options, actorAccountId: accountId };
    return ctx.transaction(async (db) => {
      const current = await lockAccount(db, accountId);
      if (await holdsLivePerson(db, current)) throw alreadyLinked();
      const inTransaction = {
        query: (text, params) => db.query(text, params),
        transaction: (work) => work(db),
      };
      const person = await recordMethods(inTransaction).create("people", record, authored);
      await db.query("update accounts set person_id = $2 where id = $1", [accountId, person.id]);
      await db.query(
        "update people set reviewed_at = now(), enriched_fields = '{}', updated_by = $2, " +
          "updated_by_person_id = $3, updated_by_account_id = $4 where id = $1",
        [person.id, authored.actor ?? null, authored.actorPersonId ?? null, accountId],
      );
      return {
        account: await findOne(db, "id", accountId),
        person: await readOne(db, DEFS.people, person.id),
      };
    });
  }

  // A pending account the roster vouches for: linked to its person and made active in one
  // transaction that holds the account row, only while it is still pending (an admin who
  // disabled it meanwhile wins), the person is live and no other account holds them, and the
  // account isn't linked to another live person. Returns { status, account }: status is the
  // account's status before (null when there is no such account), account the activated one,
  // or null when nothing changed. Another account linking the person at the same moment makes
  // this a conflict, with nothing changed.
  async function activateFromRoster(accountId, { personId, verifiedVia }) {
    return ctx.transaction(async (db) => {
      const { rows: held } = await db.query(
        'select status, person_id as "personId" from accounts where id = $1 for update',
        [accountId],
      );
      const status = held[0]?.status ?? null;
      if (status !== "pending") return { status, account: null };
      const current = held[0];
      const swaps = current.personId !== personId && (await holdsLivePerson(db, current));
      const { rows: live } = await db.query(
        "select 1 from people where id = $1 and deleted_at is null",
        [personId],
      );
      const { rows: holders } = await db.query(
        "select 1 from accounts where person_id = $1 and id <> $2",
        [personId, accountId],
      );
      if (swaps || !live[0] || holders[0]) return { status, account: null };
      await db.query(
        "update accounts set person_id = $2, status = 'active', verified_via = $3 where id = $1",
        [accountId, personId, verifiedVia],
      );
      return { status, account: await findOne(db, "id", accountId) };
    });
  }

  // Moves an active account to another Google account: its Google subject, email, name and
  // picture become the new one's, in one transaction that holds the row. The account keeps
  // its id, profile, role and sessions; the old Google account no longer signs in to it.
  // Refused (with nothing changed) for an account that isn't active, the Google account it
  // already has (invalid, reason same_account), and one another account has (conflict on
  // googleSub, also when two moves race for it).
  async function switchGoogle(accountId, fields = {}) {
    if (!isPlainObject(fields)) throw invalid("Expected Google account fields.", {});
    const unknown = unknownKeys(fields, SWITCH_FIELDS);
    if (unknown.length > 0) throw invalid("Unknown fields.", { fields: unknown });
    const { googleSub, email } = fields;
    if (typeof googleSub !== "string" || !googleSub || typeof email !== "string" || !email) {
      throw invalid("Required fields are empty.", { fields: ["googleSub", "email"] });
    }
    const columns = toColumns({
      googleSub,
      email,
      emailVerified: true,
      name: fields.name ?? null,
      pictureUrl: fields.pictureUrl ?? null,
    });
    return ctx.transaction(async (db) => {
      const { rows: held } = await db.query(
        'select status, google_sub as "googleSub" from accounts where id = $1 for update',
        [accountId],
      );
      if (!held[0]) throw notFound("account", accountId);
      if (held[0].status !== "active") throw notActive();
      if (held[0].googleSub === googleSub) throw sameAccount("googleSub");
      const { rows: others } = await db.query("select 1 from accounts where google_sub = $1", [
        googleSub,
      ]);
      if (others[0]) throw taken("googleSub");
      await updateRow(db, "accounts", accountId, columns);
      return findOne(db, "id", accountId);
    });
  }

  // An admin moves a profile from the account that holds it to another one (a member who
  // lost the Google account it signs in with, and signed in with a new one). In one
  // transaction holding both rows: the old account is unlinked and disabled, the new one
  // linked and made active. `to` must be pending or active and have no live profile; `from`
  // must still hold `personId`, a live person. Returns { from, to }.
  async function moveProfile({ fromAccountId, toAccountId, personId } = {}) {
    if (fromAccountId === toAccountId) throw sameAccount("fromAccountId");
    return ctx.transaction(async (db) => {
      // Both rows, locked in id order so two moves between the same accounts can't deadlock.
      const { rows } = await db.query(
        `select id, status, person_id as "personId" from accounts
         where id = any($1::text[]) order by id for update`,
        [[fromAccountId, toAccountId]],
      );
      const from = rows.find((row) => row.id === fromAccountId);
      const to = rows.find((row) => row.id === toAccountId);
      if (!from) throw notFound("account", fromAccountId);
      if (!to) throw notFound("account", toAccountId);
      if (!personId || from.personId !== personId) throw moved();
      await checkPerson(db, personId);
      if (to.status === "disabled") throw notActive();
      if (await holdsLivePerson(db, to)) throw alreadyLinked();
      await db.query("update accounts set person_id = null, status = 'disabled' where id = $1", [
        fromAccountId,
      ]);
      await db.query(
        `update accounts set person_id = $2, status = 'active',
           verified_via = coalesce(verified_via, 'admin')
         where id = $1`,
        [toAccountId, personId],
      );
      return {
        from: await findOne(db, "id", fromAccountId),
        to: await findOne(db, "id", toAccountId),
      };
    });
  }

  // Stamps the sign-in time only; it is not an edit, so the version stays (see the
  // touch_account trigger).
  async function touchLogin(id) {
    const { rows } = await ctx.query(
      `update accounts set last_login_at = now() where id = $1 returning ${FIELDS}`,
      [id],
    );
    if (!rows[0]) throw notFound("account", id);
    return toAccount(rows[0]);
  }

  return {
    get,
    findByGoogleSub,
    getByPersonId,
    create,
    update,
    list,
    linkPerson,
    createProfile,
    activateFromRoster,
    switchGoogle,
    moveProfile,
    touchLogin,
  };
}
