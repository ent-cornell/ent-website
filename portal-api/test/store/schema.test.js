import { mkdtemp, readdir, rm, unlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, afterEach, beforeEach, describe, expect, it } from "vitest";
// helpers.js comes first: its guard stops a run that is not on a *_test database.
import { testDatabase } from "./helpers.js";
import { migrate } from "../../db/migrate.js";
import { COLLECTIONS } from "../../lib/schema.js";
import { SCHEMA_VERSION } from "../../lib/store/index.js";
import { DEFS, SQL_TYPES } from "../../lib/store/tables.js";
import { assertTestDatabase } from "../test-database.js";

const db = testDatabase();

const SYSTEM = {
  id: "text",
  created_at: "timestamptz",
  updated_at: "timestamptz",
  created_by: "text",
  updated_by: "text",
  created_by_person_id: "text",
  updated_by_person_id: "text",
  created_by_account_id: "text",
  updated_by_account_id: "text",
  deleted_at: "timestamptz",
  version: "integer",
};
// Columns the store keeps beyond the schema's fields. ventures.name_key is generated from the
// name (migrations 0007 and 0008) and never read or written by the store; the site_approved_*
// columns (migrations 0009 and 0011) hold the virtual field siteApproved.
const EXTRA = {
  people: {
    reviewed_at: "timestamptz",
    enriched_fields: "text[]",
    site_approved_at: "timestamptz",
    site_approved_by: "text",
    site_approved_by_account_id: "text",
  },
  ventures: {
    name_key: "text",
    site_approved_at: "timestamptz",
    site_approved_by: "text",
    site_approved_by_account_id: "text",
  },
};

// information_schema spells types its own way.
function typeOf(column) {
  if (column.data_type === "ARRAY") return `${column.udt_name.slice(1)}[]`;
  if (column.data_type === "timestamp with time zone") return "timestamptz";
  return column.data_type;
}

async function columnsOf(table) {
  const { rows } = await db.sql.query(
    `select column_name, data_type, udt_name from information_schema.columns
     where table_schema = 'public' and table_name = $1`,
    [table],
  );
  return Object.fromEntries(rows.map((row) => [row.column_name, typeOf(row)]));
}

describe("schema.js and the database", () => {
  it.each(COLLECTIONS)("%s: every field has its column and every column a field", async (name) => {
    const def = DEFS[name];
    const expected = { ...SYSTEM, ...EXTRA[name] };
    for (const field of def.fields) {
      if (field.kind !== "refs") expected[field.column] = SQL_TYPES[field.kind];
    }
    expect(await columnsOf(def.table)).toEqual(expected);

    for (const field of def.fields.filter((item) => item.kind === "refs")) {
      const { table, owner, target } = field.join;
      expect(await columnsOf(table)).toEqual({
        [owner]: "text",
        [target]: "text",
        position: "integer",
      });
    }
  });

  it("SCHEMA_VERSION names the newest migration, which the test database has", async () => {
    const files = await readdir(new URL("../../db/migrations/", import.meta.url));
    const newest = files
      .filter((name) => name.endsWith(".sql"))
      .sort()
      .at(-1);
    expect(`${SCHEMA_VERSION}.sql`).toBe(newest);
    expect((await db.store.ping()).ok).toBe(true);
  });

  it("never points the tests at the dev database", () => {
    const devDatabase = "postgres://ent:ent@127.0.0.1:5433/ent_portal";
    expect(() => assertTestDatabase(devDatabase)).toThrow(/name ends in _test/);
    expect(() => assertTestDatabase(undefined)).toThrow(/name ends in _test/);
    expect(assertTestDatabase(process.env.DATABASE_URL)).toMatch(/_test$/);
  });

  it("is fully migrated: a second run changes nothing", async () => {
    expect(await migrate({ connectionString: process.env.DATABASE_URL })).toEqual([]);
  });
});

// The runner itself, on throwaway files in a schema of its own inside the test database.
describe("migrate", () => {
  const schema = "migrator_test";
  let directory;

  function scopedUrl() {
    const url = new URL(process.env.DATABASE_URL);
    url.searchParams.set("options", `-c search_path=${schema}`);
    return url.toString();
  }

  const run = () => migrate({ connectionString: scopedUrl(), directory });
  const write = (name, sql) => writeFile(join(directory, name), sql);

  async function tablesInSchema() {
    const { rows } = await db.sql.query(
      "select tablename from pg_tables where schemaname = $1 order by tablename",
      [schema],
    );
    return rows.map((row) => row.tablename);
  }

  beforeEach(async () => {
    directory = await mkdtemp(join(tmpdir(), "portal-migrations-"));
    await db.sql.query(`drop schema if exists ${schema} cascade; create schema ${schema}`);
  });

  afterEach(() => rm(directory, { recursive: true, force: true }));
  afterAll(() => db.sql.query(`drop schema if exists ${schema} cascade`));

  it("applies new files in name order and records their checksums", async () => {
    await write("0002_second.sql", "create table second (id integer);");
    await write("0001_first.sql", "create table first (id integer);");
    expect(await run()).toEqual(["0001_first", "0002_second"]);
    expect(await run()).toEqual([]);
    expect(await tablesInSchema()).toEqual(["first", "schema_migrations", "second"]);
    const { rows } = await db.sql.query(
      `select version, length(checksum) as length from ${schema}.schema_migrations order by version`,
    );
    expect(rows).toEqual([
      { version: "0001_first", length: 64 },
      { version: "0002_second", length: 64 },
    ]);
  });

  it("stops when an applied file changed or went missing", async () => {
    await write("0001_first.sql", "create table first (id integer);\nselect 1;\n");
    await run();
    // A Windows checkout's line endings are not a change.
    await write("0001_first.sql", "create table first (id integer);\r\nselect 1;\r\n");
    await expect(run()).resolves.toEqual([]);
    await write("0001_first.sql", "create table first (id bigint);\nselect 1;\n");
    await expect(run()).rejects.toMatchObject({
      code: "migration_changed",
      message: expect.stringContaining("0001_first.sql"),
    });

    await unlink(join(directory, "0001_first.sql"));
    await write("0002_second.sql", "create table second (id integer);");
    await expect(run()).rejects.toMatchObject({ code: "migration_missing" });
  });

  it("rolls back a failing file and records nothing for it", async () => {
    await write("0001_first.sql", "create table first (id integer);");
    await write("0002_broken.sql", "create table broken (id integer);\nselect 1 / 0;");
    await expect(run()).rejects.toMatchObject({
      code: "migration_failed",
      message: expect.stringContaining("0002_broken.sql"),
    });
    expect(await tablesInSchema()).toEqual(["first", "schema_migrations"]);
    await write("0002_broken.sql", "create table broken (id integer);");
    expect(await run()).toEqual(["0002_broken"]);
  });

  it("refuses badly named files", async () => {
    await write("1_First.sql", "select 1;");
    await expect(run()).rejects.toMatchObject({ code: "migration_name" });
  });

  it("applies each file once when runs overlap", async () => {
    await write("0001_first.sql", "create table first (id integer);");
    await write("0002_second.sql", "select pg_sleep(0.2); create table second (id integer);");
    await write("0003_third.sql", "create table third (id integer);");
    const runs = await Promise.all([run(), run(), run()]);
    expect(runs.flat().sort()).toEqual(["0001_first", "0002_second", "0003_third"]);
    expect(await tablesInSchema()).toEqual(["first", "schema_migrations", "second", "third"]);
  });

  it("refuses a connection pooler, which can't hold its lock", async () => {
    const pooled = "postgres://user:secret@ep-quiet-sun-pooler.us-east-2.aws.neon.tech/ent";
    await expect(migrate({ connectionString: pooled, directory })).rejects.toMatchObject({
      code: "pooled_connection",
    });
  });
});
