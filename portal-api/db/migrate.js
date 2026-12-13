// Applies db/migrations/NNNN_description.sql in filename order and records each one in
// schema_migrations with a checksum. Used by scripts/migrate.mjs, scripts/reset.mjs and the
// test setup; the API never migrates at request time.
import { createHash } from "node:crypto";
import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import pg from "pg";
import { clientConfig } from "../lib/store/pool.js";

const MIGRATIONS_DIR = fileURLToPath(new URL("./migrations/", import.meta.url));
const FILE_PATTERN = /^(\d{4}_[a-z0-9_]+)\.sql$/;
// Any constant works; it only has to be the same for every migrate run.
const LOCK_KEY = 2026_12_13;

class MigrationError extends Error {
  constructor(code, message, options) {
    super(message, options);
    this.name = "MigrationError";
    this.code = code;
  }
}

// Line endings are normalized so a Windows checkout does not look like an edited file.
function checksum(sql) {
  return createHash("sha256").update(sql.replace(/\r\n/g, "\n")).digest("hex");
}

async function readMigrations(directory) {
  const names = (await readdir(directory)).filter((name) => name.endsWith(".sql")).sort();
  const migrations = [];
  for (const name of names) {
    const match = FILE_PATTERN.exec(name);
    if (!match) {
      throw new MigrationError(
        "migration_name",
        `${name}: migration files are named NNNN_description.sql (lowercase).`,
      );
    }
    const sql = await readFile(join(directory, name), "utf8");
    migrations.push({ version: match[1], name, sql, checksum: checksum(sql) });
  }
  return migrations;
}

function checkApplied(migrations, applied) {
  const known = new Set(migrations.map((migration) => migration.version));
  for (const version of applied.keys()) {
    if (!known.has(version)) {
      throw new MigrationError(
        "migration_missing",
        `Migration ${version} is applied but its file is missing from db/migrations. ` +
          "Restore the file, or reset the dev database with: npm run db:reset -- --yes",
      );
    }
  }
  for (const migration of migrations) {
    const stored = applied.get(migration.version);
    if (stored && stored !== migration.checksum) {
      throw new MigrationError(
        "migration_changed",
        `Migration ${migration.name} changed after it was applied (checksum mismatch). ` +
          "Put the change in a new migration file instead, or reset the dev database " +
          "with: npm run db:reset -- --yes",
      );
    }
  }
}

async function applyOne(client, migration) {
  await client.query("begin");
  try {
    await client.query(migration.sql);
    await client.query("insert into schema_migrations (version, checksum) values ($1, $2)", [
      migration.version,
      migration.checksum,
    ]);
    await client.query("commit");
  } catch (error) {
    await client.query("rollback");
    throw new MigrationError(
      "migration_failed",
      `Migration ${migration.name} failed and was rolled back: ${error.message}`,
      { cause: error },
    );
  }
}

// Returns the versions it applied; an up-to-date database returns [] and changes nothing.
export async function migrate({ connectionString, directory = MIGRATIONS_DIR, log } = {}) {
  const migrations = await readMigrations(directory);
  const client = new pg.Client(clientConfig(connectionString));
  await client.connect();
  try {
    // Two migrate runs at once (a test run and a dev shell) take turns.
    await client.query("select pg_advisory_lock($1)", [LOCK_KEY]);
    await client.query(`create table if not exists schema_migrations (
      version text primary key,
      checksum text not null,
      applied_at timestamptz not null default now()
    )`);
    const { rows } = await client.query("select version, checksum from schema_migrations");
    const applied = new Map(rows.map((row) => [row.version, row.checksum]));
    checkApplied(migrations, applied);
    const done = [];
    for (const migration of migrations.filter((item) => !applied.has(item.version))) {
      await applyOne(client, migration);
      log?.(`applied ${migration.name}`);
      done.push(migration.version);
    }
    return done;
  } finally {
    await client.end();
  }
}

// Database names here come from our own constants or a checked URL, never from a request,
// but they are still validated because CREATE DATABASE cannot take a parameter.
function quoteDatabaseName(name) {
  if (!/^[a-z][a-z0-9_]*$/.test(name)) throw new Error(`Unexpected database name: ${name}`);
  return `"${name}"`;
}

export function databaseName(connectionString) {
  return decodeURIComponent(new URL(connectionString).pathname.slice(1));
}

// The same server and credentials, connected to the maintenance database instead.
function maintenanceUrl(connectionString) {
  const url = new URL(connectionString);
  url.pathname = "/postgres";
  return url.toString();
}

async function withMaintenanceClient(connectionString, work) {
  const client = new pg.Client(clientConfig(maintenanceUrl(connectionString)));
  await client.connect();
  try {
    return await work(client);
  } finally {
    await client.end();
  }
}

export async function ensureDatabase(connectionString) {
  const name = databaseName(connectionString);
  return withMaintenanceClient(connectionString, async (client) => {
    const { rowCount } = await client.query("select 1 from pg_database where datname = $1", [name]);
    if (rowCount > 0) return false;
    try {
      await client.query(`create database ${quoteDatabaseName(name)}`);
    } catch (error) {
      // Another run created it between the check and the create.
      if (error.code !== "42P04") throw error;
    }
    return true;
  });
}

export async function dropDatabase(connectionString) {
  const name = databaseName(connectionString);
  await withMaintenanceClient(connectionString, (client) =>
    client.query(`drop database if exists ${quoteDatabaseName(name)} with (force)`),
  );
}
