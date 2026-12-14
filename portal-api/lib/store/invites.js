// Invite links and codes. Only the sha256 of a token and the keyed hash of a code are stored
// (lib/auth/inviteCode.js), and no method ever returns either: an invite says only whether it
// has a code (hasCode). An invite made by an admin account remembers it (createdByAccountId),
// so it can be revoked with them.
import { prefixedId } from "../ids.js";
import { invalid, notFound } from "./errors.js";
import { checkRefs } from "./records.js";
import { insertRow, isPlainObject, iso, optionalString, toDate, unknownKeys } from "./sql.js";

// valid uses the database clock, the same one consume() checks against.
const FIELDS = `id, label, pledge_class as "pledgeClass", person_id as "personId", role,
  max_uses as "maxUses", uses, expires_at as "expiresAt", created_by as "createdBy",
  created_by_account_id as "createdByAccountId", created_at as "createdAt",
  revoked_at as "revokedAt", (code_hash is not null) as "hasCode",
  (revoked_at is null and expires_at > now() and uses < max_uses) as valid`;

const CREATABLE = new Set([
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
  if (fields.codeHash !== undefined && fields.codeHash !== null) {
    if (typeof fields.codeHash !== "string" || !TOKEN_HASH.test(fields.codeHash)) {
      throw invalid("codeHash is the keyed hash of the code.", { field: "codeHash" });
    }
    if (role !== "member") {
      throw invalid("Only a member invite has a code.", { field: "codeHash" });
    }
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
    { column: "code_hash", type: "text", value: fields.codeHash ?? null },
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

  // The invite a code belongs to, without using it: for the audit log's reason.
  async function findByCodeHash(codeHash) {
    const { rows } = await ctx.query(`select ${FIELDS} from invites where code_hash = $1`, [
      codeHash,
    ]);
    return toInvite(rows[0]);
  }

  // One statement: concurrent updates of the row queue on its lock and re-check the WHERE
  // against the new uses, so the last use can only be taken once. Null when the invite is
  // unknown, revoked, expired or used up. `column` is token_hash or code_hash.
  async function consumeBy(column, hash) {
    const { rows } = await ctx.query(
      `update invites set uses = uses + 1
       where ${column} = $1 and revoked_at is null and expires_at > now() and uses < max_uses
       returning ${FIELDS}`,
      [hash],
    );
    return toInvite(rows[0]);
  }

  const consume = (tokenHash) => consumeBy("token_hash", tokenHash);
  // A code works only for a member invite: the table allows no code on an admin one.
  const consumeByCode = (codeHash) => consumeBy("code_hash", codeHash);

  // A pending account's invite, used in one transaction that holds the account row: a use is
  // taken, the account made active with the invite's role and linked to the invite's person
  // (when it has none yet), or nothing happens. Requests from the same account queue on the
  // lock, so one account takes at most one use however many codes and links it sends at once,
  // and an admin disabling it meanwhile wins. An invite that names a person another account
  // holds lets nobody in: it is for that person alone. Returns { status, invite, refused }:
  // status is the account's status before (only "pending" takes a use, null when there is no
  // such account), invite null when nothing was used, and refused "person_taken" when the
  // invite works but its person is someone else's. `column` is token_hash or code_hash.
  async function redeemBy(column, hash, accountId) {
    return ctx.transaction(async (db) => {
      const { rows: held } = await db.query(
        'select status, person_id as "personId" from accounts where id = $1 for update',
        [accountId],
      );
      const status = held[0]?.status ?? null;
      if (status !== "pending") return { status, invite: null, refused: null };
      const { rows: found } = await db.query(
        `select id, person_id as "personId" from invites
         where ${column} = $1 and revoked_at is null and expires_at > now() and uses < max_uses
         for update`,
        [hash],
      );
      if (!found[0]) return { status, invite: null, refused: null };
      const { id, personId } = found[0];
      if (personId) {
        const { rows: holders } = await db.query(
          "select 1 from accounts where person_id = $1 and id <> $2",
          [personId, accountId],
        );
        if (holders[0]) return { status, invite: null, refused: "person_taken" };
      }
      const { rows } = await db.query(
        `update invites set uses = uses + 1 where id = $1 returning ${FIELDS}`,
        [id],
      );
      const invite = toInvite(rows[0]);
      // The invite's person, when it is live and the account has no link yet. Another account
      // linking that person at the same moment makes this a unique violation, and the whole
      // transaction, the use included, rolls back as a conflict.
      await db.query(
        `update accounts set status = 'active', role = $2, verified_via = 'invite',
           invite_pledge_class = $4,
           person_id = case
             when person_id is null
               and exists (select 1 from people where id = $3 and deleted_at is null)
             then $3 else person_id end
         where id = $1`,
        [accountId, invite.role, personId, invite.pledgeClass ?? null],
      );
      return { status, invite, refused: null };
    });
  }

  const redeemCode = (codeHash, accountId) => redeemBy("code_hash", codeHash, accountId);
  const redeemLink = (tokenHash, accountId) => redeemBy("token_hash", tokenHash, accountId);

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

  return {
    create,
    findByTokenHash,
    findByCodeHash,
    consume,
    consumeByCode,
    redeemCode,
    redeemLink,
    list,
    revoke,
    revokeCreatedBy,
  };
}
