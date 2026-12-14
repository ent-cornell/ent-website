// Google sign-in accounts. An account may link to one person; "claimed" on a person means
// an active account links to them.
import { prefixedId } from "../ids.js";
import { StoreError, invalid, notFound, versionConflict } from "./errors.js";
import { checkRefs } from "./records.js";
import { insertRow, isPlainObject, iso, unknownKeys, updateRow } from "./sql.js";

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
};

const CREATABLE = new Set(["id", ...Object.keys(COLUMNS)]);
// The Google subject identifies the account for good; it never changes.
const UPDATABLE = new Set(Object.keys(COLUMNS).filter((key) => key !== "googleSub"));

const FIELDS = `id, google_sub as "googleSub", email, email_verified as "emailVerified",
  name, picture_url as "pictureUrl", person_id as "personId", role, status,
  verified_via as "verifiedVia", request_note as "requestNote", created_at as "createdAt",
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
  const { rows } = await db.query("select version from accounts where id = $1 for update", [id]);
  if (!rows[0]) throw notFound("account", id);
  return rows[0];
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

  async function update(id, patch, { expectedVersion } = {}) {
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
  // that account's id in the details so an admin can find it.
  async function linkPerson(accountId, personId) {
    return ctx.transaction(async (db) => {
      await lockAccount(db, accountId);
      if (personId) {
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

  return { get, findByGoogleSub, getByPersonId, create, update, list, linkPerson, touchLogin };
}
