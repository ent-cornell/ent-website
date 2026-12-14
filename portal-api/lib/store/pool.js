// Connections: one lazy pg.Pool per store, sized for where it runs. The API creates one
// store per process, so this is one pool per process.
import { attachDatabasePool } from "@vercel/functions";
import pg from "pg";

// The local container from compose.yaml (dev-only credentials, bound to 127.0.0.1).
export const DEFAULT_DATABASE_URL = "postgres://ent:ent@127.0.0.1:5433/ent_portal";

// An explicit URL wins, then DATABASE_URL. The local default never applies on Vercel, where
// a missing DATABASE_URL is a configuration error.
export function resolveConnectionString(explicit) {
  const url = explicit || process.env.DATABASE_URL;
  if (url) return url;
  if (process.env.VERCEL) throw new Error("DATABASE_URL is not set");
  return DEFAULT_DATABASE_URL;
}

// pg 8 already treats sslmode=require as verify-full (certificate checked) but prints a
// security warning on every cold start saying so. Asking for verify-full states the same
// behavior outright, and keeps it when pg 9 switches require to the weaker libpq meaning.
function explicitSslMode(connectionString) {
  if (!/[?&]sslmode=require(&|$)/.test(connectionString)) return connectionString;
  if (/[?&]uselibpqcompat=/.test(connectionString)) return connectionString;
  return connectionString.replace(/([?&]sslmode=)require(?=&|$)/, "$1verify-full");
}

export function clientConfig(connectionString) {
  return { connectionString: explicitSslMode(resolveConnectionString(connectionString)) };
}

export function createPool(connectionString) {
  const onVercel = Boolean(process.env.VERCEL);
  const pool = new pg.Pool({
    ...clientConfig(connectionString),
    max: onVercel ? 3 : 5,
    idleTimeoutMillis: 10_000,
    connectionTimeoutMillis: 5_000,
  });
  // An idle client can lose its server (a restart, a hosted failover). Without a listener
  // that error would crash the process; the next query simply opens a new connection.
  pool.on("error", (error) => {
    console.error("portal-api: idle database connection failed", error.code ?? "");
  });
  // Lets Vercel keep the function alive until idle connections are released.
  if (onVercel) attachDatabasePool(pool);
  return pool;
}

export async function withTransaction(pool, work) {
  const client = await pool.connect();
  let broken = false;
  try {
    await client.query("begin");
    const result = await work(client);
    await client.query("commit");
    return result;
  } catch (error) {
    try {
      await client.query("rollback");
    } catch {
      // The connection itself failed; drop it instead of returning it to the pool.
      broken = true;
    }
    throw error;
  } finally {
    client.release(broken);
  }
}
