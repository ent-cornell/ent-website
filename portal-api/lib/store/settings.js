// Portal settings, one row per key. A missing row means the default: no announcement, the
// password hashes from the environment, session epoch 0.
import { invalid } from "./errors.js";
import { isPlainObject, unknownKeys } from "./sql.js";

const KEYS = {
  announcement: "announcement",
  passwordHash: "password_hash",
  adminPasswordHash: "admin_password_hash",
  sessionEpoch: "session_epoch",
};

const PASSWORD_KEYS = { brother: KEYS.passwordHash, admin: KEYS.adminPasswordHash };

function checkValue(name, value) {
  if (value === null) return;
  const ok =
    name === "sessionEpoch" ? Number.isInteger(value) && value >= 0 : typeof value === "string";
  if (!ok) throw invalid(`${name} has the wrong type.`, { field: name, reason: "type" });
}

export function settingsMethods(ctx) {
  // Holds the password hashes: the API uses it to check passwords and never returns it.
  async function get(db = ctx) {
    const { rows } = await db.query("select key, value from settings");
    const values = new Map(rows.map((row) => [row.key, row.value]));
    return {
      announcement: values.get(KEYS.announcement) ?? null,
      passwordHash: values.get(KEYS.passwordHash) ?? null,
      adminPasswordHash: values.get(KEYS.adminPasswordHash) ?? null,
      sessionEpoch: values.get(KEYS.sessionEpoch) ?? 0,
    };
  }

  // null or "" removes a key, which restores its default (for a password, the env hash).
  async function set(patch, { actor } = {}) {
    if (!isPlainObject(patch)) throw invalid("Expected settings.", {});
    const unknown = unknownKeys(patch, new Set(Object.keys(KEYS)));
    if (unknown.length > 0) throw invalid("Unknown settings.", { fields: unknown });
    const changes = Object.entries(patch)
      .filter(([, value]) => value !== undefined)
      .map(([name, value]) => [name, value === "" ? null : value]);
    changes.forEach(([name, value]) => checkValue(name, value));
    return ctx.transaction(async (db) => {
      for (const [name, value] of changes) {
        if (value === null) {
          await db.query("delete from settings where key = $1", [KEYS[name]]);
          continue;
        }
        await db.query(
          `insert into settings (key, value, updated_by) values ($1, $2::jsonb, $3)
           on conflict (key) do update
           set value = excluded.value, updated_at = now(), updated_by = excluded.updated_by`,
          [KEYS[name], JSON.stringify(value), actor ?? null],
        );
      }
      return get(db);
    });
  }

  // Atomic, so two admins changing passwords at once still sign everyone out.
  async function bumpEpoch({ actor } = {}, db = ctx) {
    const { rows } = await db.query(
      `insert into settings as s (key, value, updated_by) values ('session_epoch', '1', $1)
       on conflict (key) do update
       set value = to_jsonb(coalesce((s.value #>> '{}')::integer, 0) + 1),
           updated_at = now(), updated_by = excluded.updated_by
       returning (value #>> '{}')::integer as epoch`,
      [actor ?? null],
    );
    return rows[0].epoch;
  }

  // A new brother ("brother") or admin ("admin") password hash and a new session epoch in one
  // transaction: the password never changes without signing everyone out. Returns the epoch.
  async function rotatePassword(kind, hash, { actor } = {}) {
    const key = Object.hasOwn(PASSWORD_KEYS, kind) ? PASSWORD_KEYS[kind] : null;
    if (!key) throw invalid("kind is brother or admin.", { field: "kind" });
    if (typeof hash !== "string" || hash === "") {
      throw invalid("hash has the wrong type.", { field: "hash", reason: "type" });
    }
    return ctx.transaction(async (db) => {
      await db.query(
        `insert into settings (key, value, updated_by) values ($1, $2::jsonb, $3)
         on conflict (key) do update
         set value = excluded.value, updated_at = now(), updated_by = excluded.updated_by`,
        [key, JSON.stringify(hash), actor ?? null],
      );
      return bumpEpoch({ actor }, db);
    });
  }

  return { get: () => get(), set, bumpEpoch: (options) => bumpEpoch(options), rotatePassword };
}
