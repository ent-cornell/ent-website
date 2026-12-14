// The portal's database layer: the API reaches Postgres only through this store.
//
//   const store = createStore(); // DATABASE_URL, else the local container
//   await store.create("people", { id, name, status }, { actor });
//
// Records use the API's camelCase shape from lib/schema.js. Errors a caller can cause are
// StoreErrors with a code (invalid, invalid_ref, lineage_cycle, conflict, version_conflict,
// not_found) and details; anything else is an outage or a bug.
import { accountMethods } from "./accounts.js";
import { auditMethods } from "./audit.js";
import { StoreError, toStoreError } from "./errors.js";
import { inviteMethods } from "./invites.js";
import { peopleMethods } from "./people.js";
import { photoMethods } from "./photos.js";
import { createPool, withTransaction } from "./pool.js";
import { rateLimitMethods } from "./rate-limit.js";
import { recordMethods } from "./records.js";
import { semesterMethods } from "./semester.js";
import { settingsMethods } from "./settings.js";
import { iso } from "./sql.js";
import { transferMethods } from "./transfer.js";

export { StoreError };

// A Postgres error a caller can cause (a taken email, a value out of range) leaves the
// store as a StoreError, whichever method raised it.
function mapErrors(methods) {
  return Object.fromEntries(
    Object.entries(methods).map(([name, method]) => [
      name,
      async (...args) => {
        try {
          return await method(...args);
        } catch (error) {
          throw toStoreError(error);
        }
      },
    ]),
  );
}

// The newest migration in db/migrations: the schema this code expects. GET /health reports the
// database as down until it has run, and test/store/schema.test.js keeps the two in step.
export const SCHEMA_VERSION = "0013_account_invite_class";

// Create one store per process (at module level in the API): its pool opens on the first
// query, so importing the API never touches the database.
export function createStore({ connectionString } = {}) {
  let pool = null;
  const getPool = () => {
    pool ??= createPool(connectionString);
    return pool;
  };
  const ctx = {
    query: (text, params) => getPool().query(text, params),
    transaction: (work) => withTransaction(getPool(), work),
  };
  const { findForSignIn, setReviewed, lineage, visibility } = peopleMethods(ctx);

  return {
    ...mapErrors(recordMethods(ctx)),
    ...mapErrors(transferMethods(ctx)),
    ...mapErrors({ lineage }),
    people: mapErrors({ findForSignIn, setReviewed, visibility, ...semesterMethods(ctx) }),
    accounts: mapErrors(accountMethods(ctx)),
    invites: mapErrors(inviteMethods(ctx)),
    settings: mapErrors(settingsMethods(ctx)),
    audit: mapErrors(auditMethods(ctx)),
    photos: mapErrors(photoMethods(ctx)),
    rateLimit: mapErrors(rateLimitMethods(ctx)),

    // ok once the newest migration has run; until then other queries would fail.
    async ping() {
      const { rows } = await ctx.query(
        `select now() as now,
           exists (select 1 from schema_migrations where version = $1) as current`,
        [SCHEMA_VERSION],
      );
      return { ok: rows[0].current === true, serverTime: iso(rows[0].now) };
    },

    // Ends the pool; a later call opens a new one.
    async close() {
      const open = pool;
      pool = null;
      if (open) await open.end();
    },
  };
}
