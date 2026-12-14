// Migration 0004 on a database written before it. A schema of its own in the test database is
// migrated to 0003, gets the rows and audit entries the code of that time wrote, and is then
// migrated to the end: the rows find their authors' accounts, or the one person with their
// name, without a version or updatedAt changing. All names here are made up.
import { copyFile, mkdtemp, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
// helpers.js comes first: its guard stops a run that is not on a *_test database.
import { testDatabase } from "./helpers.js";
import { migrate } from "../../db/migrate.js";
import { createStore } from "../../lib/store/index.js";

const db = testDatabase();
const SCHEMA = "upgrade_test";
const MIGRATIONS = fileURLToPath(new URL("../../db/migrations/", import.meta.url));

function scopedUrl() {
  const url = new URL(process.env.DATABASE_URL);
  url.searchParams.set("options", `-c search_path=${SCHEMA}`);
  return url.toString();
}

const ids = {
  sam: "p_sam0000001",
  vera: "p_vera000001",
  nia: "p_nia0000001",
  iris: "p_iris000001",
  twinA: "p_twin000001",
  twinB: "p_twin000002",
  samAccount: "a_sam0000001",
  veraAccount: "a_vera000001",
  niaAccount: "a_nia0000001",
  venture: "v_venture001",
  contact: "c_contact001",
  interaction: "i_interact01",
  imported: "r_imported01",
  seeded: "r_seeded0001",
  twins: "r_twins00001",
};

// Rows as the code before 0004 wrote them, with the audit entries it logged.
async function writeOldRows(query) {
  const people = [
    [ids.sam, "Sam Secret"],
    [ids.vera, "Vera Viewer"],
    [ids.nia, "Nia New"],
    [ids.iris, "Iris Example"],
    [ids.twinA, "Twin Example"],
    [ids.twinB, "Twin Example"],
  ];
  for (const [id, name] of people) {
    await query("insert into people (id, name, status) values ($1, $2, 'active')", [id, name]);
  }
  for (const [id, personId] of [
    [ids.samAccount, ids.sam],
    [ids.veraAccount, ids.vera],
    [ids.niaAccount, null],
  ]) {
    await query(
      `insert into accounts (id, google_sub, email, email_verified, person_id, role, status)
       values ($1, $1, $1 || '@example.com', true, $2, 'member', 'active')`,
      [id, personId],
    );
  }
  const record = (table, id, createdBy, updatedBy, extra = {}) =>
    query(
      `insert into ${table} (id, created_by, updated_by, ${Object.keys(extra).join(", ")})
       values ($1, $2, $3, ${Object.keys(extra).map((_, index) => `$${index + 4}`)})`,
      [id, createdBy, updatedBy, ...Object.values(extra)],
    );
  const entry = (minutes, actor, accountId, action, collection, recordId) =>
    query(
      `insert into audit_log (at, actor, account_id, action, collection, record_id)
       values (now() - make_interval(mins => $1), $2, $3, $4, $5, $6)`,
      [minutes, actor, accountId, action, collection, recordId],
    );

  // Sam wrote the venture; the admin password changed it last.
  await record("ventures", ids.venture, "Sam Secret", "Admin", { name: "Example Labs" });
  await entry(30, "Sam Secret", ids.samAccount, "record.create", "ventures", ids.venture);
  await entry(20, "Admin", null, "record.update", "ventures", ids.venture);
  // Nia wrote the contact before having a profile, then made one.
  await record("contacts", ids.contact, "Nia Google", "Nia Google", { name: "Casey Sample" });
  await entry(30, "Nia Google", ids.niaAccount, "record.create", "contacts", ids.contact);
  await query("update accounts set person_id = $1 where id = $2", [ids.nia, ids.niaAccount]);
  // Vera wrote the interaction; db:seed changed it last and logged no record.
  await record("interactions", ids.interaction, "Vera Viewer", "db:seed", {
    date: "2026-11-02",
    type: "speaker",
    title: "Founder talk",
  });
  await entry(30, "Vera Viewer", ids.veraAccount, "record.create", "interactions", ids.interaction);
  // Imports: createdBy from their files, logged without record ids.
  const resource = (id, createdBy) =>
    record("resources", id, createdBy, "Ada Admin", { title: "Deck", category: "templates" });
  await resource(ids.imported, "Sam Secret");
  await resource(ids.seeded, "Iris Example");
  await resource(ids.twins, "Twin Example");
  await entry(10, "Ada Admin", null, "admin.import", null, null);
}

describe("migration 0004 on rows written before it", () => {
  let directory;
  let store;

  beforeAll(async () => {
    directory = await mkdtemp(join(tmpdir(), "portal-upgrade-"));
    await db.sql.query(`drop schema if exists ${SCHEMA} cascade; create schema ${SCHEMA}`);
    const files = (await readdir(MIGRATIONS)).filter((name) => name.endsWith(".sql")).sort();
    const before = files.filter((name) => name < "0004");
    for (const name of before) await copyFile(join(MIGRATIONS, name), join(directory, name));
    await migrate({ connectionString: scopedUrl(), directory });
    store = createStore({ connectionString: scopedUrl() });
  });

  afterAll(async () => {
    await store?.close();
    await db.sql.query(`drop schema if exists ${SCHEMA} cascade`);
    await rm(directory, { recursive: true, force: true });
  });

  it("finds each author's account, or the one person with their name", async () => {
    const query = (text, params) =>
      db.sql.query(text.replace(/\b(insert into|update) (\w+)/g, `$1 ${SCHEMA}.$2`), params);
    await writeOldRows(query);
    const tables = ["ventures", "contacts", "interactions", "resources"];
    const versions = async () => {
      const rows = [];
      for (const table of tables) {
        const result = await db.sql.query(
          `select id, version, updated_at from ${SCHEMA}.${table} order by id`,
        );
        rows.push(...result.rows);
      }
      return rows;
    };
    const before = await versions();

    expect(await migrate({ connectionString: scopedUrl() })).toEqual(["0004_author_accounts"]);
    expect(await versions()).toEqual(before);

    const authors = {};
    for (const table of tables) {
      const { rows } = await db.sql.query(
        `select id, created_by_account_id, created_by_person_id, updated_by_account_id,
           updated_by_person_id from ${SCHEMA}.${table}`,
      );
      for (const row of rows) authors[row.id] = row;
    }
    expect(authors).toEqual({
      [ids.venture]: {
        id: ids.venture,
        created_by_account_id: ids.samAccount,
        created_by_person_id: null,
        updated_by_account_id: null,
        updated_by_person_id: null,
      },
      [ids.contact]: {
        id: ids.contact,
        created_by_account_id: ids.niaAccount,
        created_by_person_id: null,
        updated_by_account_id: ids.niaAccount,
        updated_by_person_id: null,
      },
      [ids.interaction]: {
        id: ids.interaction,
        created_by_account_id: ids.veraAccount,
        created_by_person_id: null,
        updated_by_account_id: null,
        updated_by_person_id: null,
      },
      [ids.imported]: {
        id: ids.imported,
        created_by_account_id: ids.samAccount,
        created_by_person_id: null,
        updated_by_account_id: null,
        updated_by_person_id: null,
      },
      [ids.seeded]: {
        id: ids.seeded,
        created_by_account_id: null,
        created_by_person_id: ids.iris,
        updated_by_account_id: null,
        updated_by_person_id: null,
      },
      [ids.twins]: {
        id: ids.twins,
        created_by_account_id: null,
        created_by_person_id: null,
        updated_by_account_id: null,
        updated_by_person_id: null,
      },
    });

    // The API reads each author's person through the account.
    const read = async (collection, id) => {
      const { createdByPersonId, updatedByPersonId } = await store.get(collection, id);
      return [createdByPersonId, updatedByPersonId];
    };
    expect(await read("ventures", ids.venture)).toEqual([ids.sam, null]);
    expect(await read("contacts", ids.contact)).toEqual([ids.nia, ids.nia]);
    expect(await read("interactions", ids.interaction)).toEqual([ids.vera, null]);
    expect(await read("resources", ids.imported)).toEqual([ids.sam, null]);
    expect(await read("resources", ids.seeded)).toEqual([ids.iris, null]);
    expect(await read("resources", ids.twins)).toEqual([null, null]);
  });
});
