// The audit log: append-only, read newest first. Entries name fields, never their values
// (details.changed lists field names), and carry a hashed IP, never the address. Sign-in
// entries (auth.*) are kept 180 days: appending one deletes those older. Changes to records,
// accounts and settings are kept.
import { invalid } from "./errors.js";
import { isPlainObject, iso, unknownKeys } from "./sql.js";

const COLUMNS = {
  actor: "actor",
  accountId: "account_id",
  role: "role",
  action: "action",
  collection: "collection",
  recordId: "record_id",
  ipHash: "ip_hash",
  details: "details",
};

const FIELDS = `id, at, actor, account_id as "accountId", role, action, collection,
  record_id as "recordId", ip_hash as "ipHash", details`;

function toEntry(row) {
  return { ...row, id: Number(row.id), at: iso(row.at) };
}

function entryValue(key, value) {
  if (value === null) return null;
  if (key === "details") {
    if (!isPlainObject(value)) throw invalid("details is an object.", { field: key });
    return JSON.stringify(value);
  }
  if (typeof value !== "string") throw invalid(`${key} is text.`, { field: key });
  return value;
}

function entryValues(entry) {
  return Object.keys(COLUMNS).map((key) => entryValue(key, entry[key] ?? null));
}

export function auditMethods(ctx) {
  async function append(entry) {
    if (!isPlainObject(entry)) throw invalid("Expected an audit entry.", {});
    const unknown = unknownKeys(entry, new Set(Object.keys(COLUMNS)));
    if (unknown.length > 0) throw invalid("Unknown audit fields.", { fields: unknown });
    if (typeof entry.action !== "string" || entry.action === "") {
      throw invalid("An audit entry needs an action.", { field: "action" });
    }
    const columns = Object.values(COLUMNS).join(", ");
    const { rows } = await ctx.query(
      `insert into audit_log (${columns})
       values ($1, $2, $3, $4, $5, $6, $7, $8::jsonb) returning ${FIELDS}`,
      entryValues(entry),
    );
    if (entry.action.startsWith("auth.")) {
      await ctx.query(
        "delete from audit_log where action like 'auth.%' and at < now() - interval '180 days'",
      );
    }
    return toEntry(rows[0]);
  }

  // Newest first. beforeId pages back: pass the smallest id of the previous page.
  async function list({ limit = 200, beforeId } = {}) {
    const size = Math.min(Math.max(Math.trunc(Number(limit)) || 200, 1), 1000);
    const before = beforeId ?? null;
    if (before !== null && !/^\d+$/.test(String(before))) {
      throw invalid("beforeId is an entry id.", { field: "beforeId" });
    }
    const { rows } = await ctx.query(
      `select ${FIELDS} from audit_log
       where ($2::bigint is null or id < $2::bigint)
       order by id desc limit $1`,
      [size, before === null ? null : String(before)],
    );
    return rows.map(toEntry);
  }

  return { append, list };
}
