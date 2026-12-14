// Invite links. Only the sha256 of a token is stored, and no method ever returns it. An invite
// made by an admin account remembers it (createdByAccountId), so it can be revoked with them.
import { prefixedId } from "../ids.js";
import { invalid, notFound } from "./errors.js";
import { checkRefs } from "./records.js";
import { insertRow, isPlainObject, iso, optionalString, toDate, unknownKeys } from "./sql.js";

// valid uses the database clock, the same one consume() checks against.
const FIELDS = `id, label, pledge_class as "pledgeClass", person_id as "personId", role,
  max_uses as "maxUses", uses, expires_at as "expiresAt", created_by as "createdBy",
  created_by_account_id as "createdByAccountId", created_at as "createdAt",
  revoked_at as "revokedAt",
  (revoked_at is null and expires_at > now() and uses < max_uses) as valid`;

const CREATABLE = new Set([
  "tokenHash",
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

function toInvite(row) {
  if (!row) return null;
  return {
    ...row,
    expiresAt: iso(row.expiresAt),
    createdAt: iso(row.createdAt),
    revokedAt: iso(row.revokedAt),
  };
}

function inviteColumns(fields) {
  const { tokenHash, label, maxUses = 1, role = "member" } = fields;
  if (typeof tokenHash !== "string" || !TOKEN_HASH.test(tokenHash)) {
    throw invalid("tokenHash is the sha256 hex of the token.", { field: "tokenHash" });
  }
  if (typeof label !== "string" || label.trim() === "") {
    throw invalid("An invite needs a label.", { field: "label" });
  }
  if (!Number.isInteger(maxUses)) throw invalid("maxUses is a whole number.", { field: "maxUses" });
  const expiresAt = toDate(fields.expiresAt);
  if (!expiresAt) throw invalid("expiresAt is a date.", { field: "expiresAt" });
  const optional = {
    pledgeClass: "pledge_class",
    personId: "person_id",
    createdBy: "created_by",
    createdByAccountId: "created_by_account_id",
  };
  const extra = Object.entries(optional).map(([key, column]) => {
    const value = optionalString(fields[key]);
    if (value === undefined) throw invalid(`${key} has the wrong type.`, { field: key });
    return { column, type: "text", value };
  });
  return [
    { column: "token_hash", type: "text", value: tokenHash },
    { column: "label", type: "text", value: label },
    { column: "role", type: "text", value: role },
    { column: "max_uses", type: "integer", value: maxUses },
    { column: "expires_at", type: "timestamptz", value: expiresAt },
    ...extra,
  ];
}

export function inviteMethods(ctx) {
  async function create(fields = {}) {
    if (!isPlainObject(fields)) throw invalid("Expected invite fields.", {});
    const unknown = unknownKeys(fields, CREATABLE);
    if (unknown.length > 0) throw invalid("Unknown fields.", { fields: unknown });
    const id = prefixedId("inv");
    const columns = [{ column: "id", type: "text", value: id }, ...inviteColumns(fields)];
    return ctx.transaction(async (db) => {
      if (fields.personId) {
        await checkRefs(db, [{ field: "personId", of: "people", ids: [fields.personId] }]);
      }
      await insertRow(db, "invites", columns);
      const { rows } = await db.query(`select ${FIELDS} from invites where id = $1`, [id]);
      return toInvite(rows[0]);
    });
  }

  // Looks without using it: for the join page, which shows the invite before sign-in.
  async function findByTokenHash(tokenHash) {
    const { rows } = await ctx.query(`select ${FIELDS} from invites where token_hash = $1`, [
      tokenHash,
    ]);
    return toInvite(rows[0]);
  }

  // One statement: concurrent updates of the row queue on its lock and re-check the WHERE
  // against the new uses, so the last use can only be taken once. Null when the invite is
  // unknown, revoked, expired or used up.
  async function consume(tokenHash) {
    const { rows } = await ctx.query(
      `update invites set uses = uses + 1
       where token_hash = $1 and revoked_at is null and expires_at > now() and uses < max_uses
       returning ${FIELDS}`,
      [tokenHash],
    );
    return toInvite(rows[0]);
  }

  // Newest first, for the admin page.
  async function list() {
    const { rows } = await ctx.query(
      `select ${FIELDS} from invites order by created_at desc, id desc`,
    );
    return rows.map(toInvite);
  }

  // Revoking twice keeps the first revocation time.
  async function revoke(id) {
    const { rows } = await ctx.query(
      `update invites set revoked_at = coalesce(revoked_at, now()) where id = $1
       returning ${FIELDS}`,
      [id],
    );
    if (!rows[0]) throw notFound("invite", id);
    return toInvite(rows[0]);
  }

  // Revokes the invites an account made that could still be used; returns how many.
  async function revokeCreatedBy(accountId) {
    const { rowCount } = await ctx.query(
      `update invites set revoked_at = now()
       where created_by_account_id = $1 and revoked_at is null
         and expires_at > now() and uses < max_uses`,
      [accountId],
    );
    return rowCount;
  }

  return { create, findByTokenHash, consume, list, revoke, revokeCreatedBy };
}
