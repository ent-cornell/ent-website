// Migrations on a database written before them. A schema of its own in the test database is
// migrated to just before the migration under test, gets the rows the code of that time wrote,
// and is then migrated on. All names here are made up.
//
// 0004: the rows find their authors' accounts, or the one person with their name, without a
// version or updatedAt changing.
// 0005: each venture's category becomes its sectors, again without a version or updatedAt
// changing, and the category column goes.
// 0006: an acquired or closed venture with no status gets that status, versions untouched.
// 0007: every venture gets its name key (NFD), versions untouched, and a second live venture
// with the same key is refused from then on.
// 0008: the key folds compatibility forms too (NFKD), the same as ventureNameKey in
// lib/schema.js, versions untouched; it stops on a live name with no key, or a new clash.
// 0009: every live venture on show today is approved for entcornell.com by "migration 0009",
// versions untouched, and the public feed keeps listing exactly those.
// 0010: invites gain a code; the ones made before it have none, and their links keep working.
// And production's path: a database at 0002 with seed data runs 0003 to the newest in one go.
import { copyFile, mkdtemp, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
// helpers.js comes first: its guard stops a run that is not on a *_test database.
import { testDatabase } from "./helpers.js";
import { migrate } from "../../db/migrate.js";
import { sha256Hex } from "../../lib/ids.js";
import { ventureNameKey } from "../../lib/schema.js";
import { createStore } from "../../lib/store/index.js";

const db = testDatabase();
const MIGRATIONS = fileURLToPath(new URL("../../db/migrations/", import.meta.url));

function scopedUrl(schema) {
  const url = new URL(process.env.DATABASE_URL);
  url.searchParams.set("options", `-c search_path=${schema}`);
  return url.toString();
}

// A schema of its own, migrated up to (not including) migration `before`. `upTo(version)`
// applies the migrations up to and including that one and returns what it applied.
function upgradeSchema(schema, before) {
  const state = { directory: null, store: null };
  // Copies the migrations whose number is at most `last` (four digits) into the directory.
  const copyUpTo = async (last) => {
    const files = (await readdir(MIGRATIONS)).filter((name) => name.endsWith(".sql"));
    for (const name of files.filter((file) => file.slice(0, 4) <= last)) {
      await copyFile(join(MIGRATIONS, name), join(state.directory, name));
    }
  };

  beforeAll(async () => {
    state.directory = await mkdtemp(join(tmpdir(), "portal-upgrade-"));
    await db.sql.query(`drop schema if exists ${schema} cascade; create schema ${schema}`);
    await copyUpTo(String(Number(before) - 1).padStart(4, "0"));
    await migrate({ connectionString: scopedUrl(schema), directory: state.directory });
  });

  afterAll(async () => {
    await state.store?.close();
    await db.sql.query(`drop schema if exists ${schema} cascade`);
    await rm(state.directory, { recursive: true, force: true });
  });

  return {
    // The test database's client, with inserts and updates sent to the schema.
    query: (text, params) =>
      db.sql.query(text.replace(/\b(insert into|update) (\w+)/g, `$1 ${schema}.$2`), params),
    async upTo(last) {
      await copyUpTo(last);
      return migrate({ connectionString: scopedUrl(schema), directory: state.directory });
    },
    // The store on the schema, once every migration has run.
    async store() {
      await migrate({ connectionString: scopedUrl(schema) });
      state.store ??= createStore({ connectionString: scopedUrl(schema) });
      return state.store;
    },
  };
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
  const schema = upgradeSchema("upgrade_0004_test", "0004");

  it("finds each author's account, or the one person with their name", async () => {
    await writeOldRows(schema.query);
    const tables = ["ventures", "contacts", "interactions", "resources"];
    const versions = async () => {
      const rows = [];
      for (const table of tables) {
        const result = await db.sql.query(
          `select id, version, updated_at from upgrade_0004_test.${table} order by id`,
        );
        rows.push(...result.rows);
      }
      return rows;
    };
    const before = await versions();

    expect(await schema.upTo("0004")).toEqual(["0004_author_accounts"]);
    expect(await versions()).toEqual(before);

    const authors = {};
    for (const table of tables) {
      const { rows } = await db.sql.query(
        `select id, created_by_account_id, created_by_person_id, updated_by_account_id,
           updated_by_person_id from upgrade_0004_test.${table}`,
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
    const store = await schema.store();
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

// Every category a venture could have before 0005, and the sectors it gets.
const OLD_CATEGORIES = [
  ["Tech", []],
  ["AI", ["AI"]],
  ["Fintech", ["Fintech"]],
  ["Consumer", ["Consumer apps"]],
  ["Food & Beverage", ["Consumer goods"]],
  ["Fashion", ["Consumer goods"]],
  ["Retail", ["Consumer goods"]],
  ["Travel", ["Consumer apps"]],
  ["Health", ["Healthcare"]],
  ["Climate & Energy", ["Climate"]],
  ["Education", ["Education"]],
  ["Media & Creative", ["Media"]],
  ["Marketplace", ["Marketplaces"]],
  ["Hardware", ["Deeptech"]],
  ["Services", ["B2B"]],
  ["Social Impact", ["Social impact"]],
  ["Other", []],
  [null, []],
];

const ventureId = (index) => `v_old${String(index).padStart(7, "0")}`;

describe("migration 0005 on ventures written before it", () => {
  const schema = upgradeSchema("upgrade_0005_test", "0005");

  it("turns each category into sectors and leaves versions alone", async () => {
    await schema.query(
      "insert into people (id, name, status) values ('p_founder001', 'Fran Founder', 'active')",
    );
    for (const [index, [category]] of OLD_CATEGORIES.entries()) {
      await schema.query(
        `insert into ventures (id, name, category, stage, hiring, created_by, updated_by)
         values ($1, $2, $3, 'launched', true, 'db:seed', 'db:seed')`,
        [ventureId(index), `Example ${index}`, category],
      );
    }
    // A venture edited since it was created, so its version is past 1.
    await schema.query("update ventures set tagline = 'Edited' where id = $1", [ventureId(1)]);
    await schema.query(
      "insert into venture_founders (venture_id, person_id, position) values ($1, $2, 0)",
      [ventureId(1), "p_founder001"],
    );
    const versions = async () =>
      (
        await db.sql.query(
          "select id, version, updated_at from upgrade_0005_test.ventures order by id",
        )
      ).rows;
    const before = await versions();
    expect(before.find((row) => row.id === ventureId(1)).version).toBe(2);

    expect(await schema.upTo("0005")).toEqual(["0005_venture_sectors"]);
    expect(await versions()).toEqual(before);

    const { rows } = await db.sql.query(
      `select id, sectors, status, show_on_site from upgrade_0005_test.ventures order by id`,
    );
    expect(rows).toEqual(
      OLD_CATEGORIES.map(([, sectors], index) => ({
        id: ventureId(index),
        sectors,
        status: null,
        show_on_site: false,
      })),
    );
    const { rows: columns } = await db.sql.query(
      `select column_name from information_schema.columns
       where table_schema = 'upgrade_0005_test' and table_name = 'ventures'
         and column_name = 'category'`,
    );
    expect(columns).toEqual([]);

    // The API reads the moved values, and the rest of the record as it was.
    const store = await schema.store();
    const venture = await store.get("ventures", ventureId(4));
    expect(venture).toMatchObject({
      name: "Example 4",
      sectors: ["Consumer goods"],
      status: null,
      showOnSite: false,
      stage: "launched",
      hiring: true,
      version: 1,
    });
    expect(venture).not.toHaveProperty("category");
    expect(await store.get("ventures", ventureId(1))).toMatchObject({
      sectors: ["AI"],
      tagline: "Edited",
      founderIds: ["p_founder001"],
      version: 2,
    });
  });
});

describe("migration 0006 on ventures written before it", () => {
  const schema = upgradeSchema("upgrade_0006_test", "0006");

  it("gives an acquired or closed venture that status, and leaves versions alone", async () => {
    const ventures = [
      // id, stage, status before, status after
      ["v_acquired01", "acquired", null, "acquired"],
      ["v_closed0001", "closed", null, "closed"],
      ["v_launched01", "launched", null, null],
      ["v_nostage001", null, null, null],
      ["v_chosen0001", "closed", "active", "active"],
    ];
    for (const [id, stage, status] of ventures) {
      await schema.query(
        `insert into ventures (id, name, stage, status, created_by, updated_by)
         values ($1, $2, $3, $4, 'db:seed', 'db:seed')`,
        [id, `Example ${id}`, stage, status],
      );
    }
    await schema.query("update ventures set tagline = 'Edited' where id = $1", ["v_closed0001"]);
    const versions = async () =>
      (
        await db.sql.query(
          "select id, version, updated_at from upgrade_0006_test.ventures order by id",
        )
      ).rows;
    const before = await versions();

    expect(await schema.upTo("0006")).toEqual(["0006_venture_status_from_stage"]);
    expect(await versions()).toEqual(before);
    const { rows } = await db.sql.query(
      "select id, stage, status from upgrade_0006_test.ventures order by id",
    );
    expect(rows).toEqual(
      ventures
        .map(([id, stage, , status]) => ({ id, stage, status }))
        .sort((a, b) => (a.id < b.id ? -1 : 1)),
    );

    const store = await schema.store();
    expect(await store.get("ventures", "v_closed0001")).toMatchObject({
      stage: "closed",
      status: "closed",
      tagline: "Edited",
      version: 2,
    });
  });
});

// Names that decompose, fold or vanish, to hold Postgres's key to the JavaScript one.
const TRICKY_NAMES = [
  "Café Labs",
  "  Spaced   Out  ",
  "ÅNGSTRÖM Ventures",
  "Ünïcode-Labs!",
  "Straße Co",
  "ﬁnance Hub",
  "\u212Aelvin Labs",
  "\u01C4ebt Co",
  "Ｆｕｌｌ Width 2",
  "Ⅻ Twelve",
  "Ołówek 7",
  "١٢٣ Digits",
  "Señor Ñandú",
];

// The key migration 0007 stored, before 0008 folded compatibility forms.
const nfdKey = (name) =>
  String(name ?? "")
    .normalize("NFD")
    .replace(/[^a-z0-9]/gi, "")
    .toLowerCase();

describe("migration 0007 on ventures written before it", () => {
  const schema = upgradeSchema("upgrade_0007_test", "0007");

  it("keys every name as ventureNameKey does, and leaves versions alone", async () => {
    const ventures = [
      // id, name, deleted
      ["v_cafe000001", "Café Labs", false],
      ["v_cafe000002", "cafe labs", true],
      ["v_nokey00001", "!!!", false],
      ["v_nokey00002", "\u2014", false],
      ["v_noname0001", null, false],
      ...TRICKY_NAMES.slice(1).map((name, index) => [
        `v_tricky${String(index).padStart(4, "0")}`,
        name,
        false,
      ]),
    ];
    for (const [id, name, deleted] of ventures) {
      await schema.query(
        `insert into ventures (id, name, deleted_at, created_by, updated_by)
         values ($1, $2, ${deleted ? "now()" : "null"}, 'db:seed', 'db:seed')`,
        [id, name],
      );
    }
    await schema.query("update ventures set tagline = 'Edited' where id = $1", ["v_cafe000001"]);
    const versions = async () =>
      (
        await db.sql.query(
          "select id, version, updated_at from upgrade_0007_test.ventures order by id",
        )
      ).rows;
    const before = await versions();

    expect(await schema.upTo("0007")).toEqual(["0007_venture_name_key"]);
    expect(await versions()).toEqual(before);
    const { rows } = await db.sql.query(
      "select id, name, name_key from upgrade_0007_test.ventures order by id",
    );
    for (const row of rows) {
      const key = nfdKey(row.name);
      expect([row.id, row.name_key]).toEqual([row.id, key === "" ? null : key]);
    }

    // From now on a live clash is refused, by the index and by the store.
    await expect(
      schema.query("insert into ventures (id, name) values ('v_clash00001', 'CAFE-LABS')"),
    ).rejects.toMatchObject({ code: "23505", constraint: "ventures_name_key" });
    // 0008 refuses live names with no key, so these two are deleted before it runs.
    await schema.query(
      "update ventures set deleted_at = now() where id in ('v_nokey00001', 'v_nokey00002')",
    );
    const store = await schema.store();
    await expect(
      store.create("ventures", { id: "v_clash00002", name: "Cafe Labs!" }),
    ).rejects.toMatchObject({
      code: "conflict",
      details: { field: "name", reason: "already_listed" },
    });
    // Names without a key never clash with each other.
    expect(await store.create("ventures", { id: "v_nokey00003", name: "???" })).toMatchObject({
      name: "???",
    });
    expect(await store.restore("ventures", "v_cafe000002").catch((error) => error.details)).toEqual(
      {
        field: "name",
        reason: "already_listed",
      },
    );
    expect(await store.get("ventures", "v_cafe000001")).toMatchObject({
      name: "Café Labs",
      tagline: "Edited",
      version: 2,
    });
  });
});

// Ventures as a database at 0006 holds them, with names that only 0008's key folds together.
async function writeVentures(schema, ventures) {
  for (const [id, name, deleted] of ventures) {
    await schema.query(
      `insert into ventures (id, name, deleted_at, created_by, updated_by)
       values ($1, $2, ${deleted ? "now()" : "null"}, 'db:seed', 'db:seed')`,
      [id, name],
    );
  }
}

const versionsOf = async (schema) =>
  (await db.sql.query(`select id, version, updated_at from ${schema}.ventures order by id`)).rows;

describe("migration 0008 on ventures written before it", () => {
  const schema = upgradeSchema("upgrade_0008_test", "0007");

  it("keys every name as ventureNameKey does, folding compatibility forms", async () => {
    await writeVentures(schema, [
      ["v_fran000001", "Fran Labs", false],
      // Only 0008 folds these onto Fran Labs; deleted, they block nothing.
      ["v_fran000002", "\uFF26\uFF52\uFF41\uFF4E Labs", true],
      ["v_fran000003", "\u{1D405}\u{1D42B}\u{1D41A}\u{1D427} Labs", true],
      ["v_profit0001", "Pro\uFB01t Co", false],
      ["v_roman00001", "\u2168 Co", false],
      ["v_noname0001", null, false],
      ["v_nokey00001", "\u65e5\u672c", true],
      ...TRICKY_NAMES.map((name, index) => [
        `v_tricky${String(index).padStart(4, "0")}`,
        name,
        false,
      ]),
    ]);
    await schema.query("update ventures set tagline = 'Edited' where id = $1", ["v_fran000001"]);
    const before = await versionsOf("upgrade_0008_test");

    expect(await schema.upTo("0008")).toEqual([
      "0007_venture_name_key",
      "0008_venture_name_key_nfkd",
    ]);
    expect(await versionsOf("upgrade_0008_test")).toEqual(before);
    const { rows } = await db.sql.query(
      "select id, name, name_key from upgrade_0008_test.ventures order by id",
    );
    for (const row of rows) {
      const key = ventureNameKey(row.name);
      expect([row.id, row.name_key]).toEqual([row.id, key === "" ? null : key]);
    }
    expect(rows.find((row) => row.id === "v_profit0001").name_key).toBe("profitco");
    expect(rows.find((row) => row.id === "v_roman00001").name_key).toBe("ixco");

    const store = await schema.store();
    for (const name of ["Profit Co", "IX Co", "\u24BB\u24C7\u24B6\u24C3 Labs"]) {
      await expect(store.create("ventures", { id: "v_clash00001", name })).rejects.toMatchObject({
        code: "conflict",
        details: { field: "name", reason: "already_listed" },
      });
    }
    await expect(store.restore("ventures", "v_fran000002")).rejects.toMatchObject({
      details: { field: "name", reason: "already_listed" },
    });
    expect(await store.get("ventures", "v_fran000001")).toMatchObject({
      tagline: "Edited",
      version: 2,
    });
  });
});

// The newest migration a schema has applied.
async function appliedIn(schema) {
  const { rows } = await db.sql.query(
    `select version from ${schema}.schema_migrations order by version desc limit 1`,
  );
  return rows[0].version;
}

describe("migration 0008 on a live name it can't key", () => {
  const schema = upgradeSchema("upgrade_0008_nokey_test", "0007");

  it("stops at 0007, and runs once the venture is renamed", async () => {
    await writeVentures(schema, [
      ["v_tea0000001", "\u65e5\u672c\u8336", false],
      ["v_rocket0001", "\u{1F680}", true],
      ["v_plain00001", "Plain Co", false],
    ]);
    const error = await schema.upTo("0008").catch((failure) => failure);
    expect(error).toMatchObject({ code: "migration_failed" });
    expect(error.message).toMatch(/0008_venture_name_key_nfkd.*has no letter \(a to z\) or digit/);
    expect(await appliedIn("upgrade_0008_nokey_test")).toBe("0007_venture_name_key");

    await schema.query("update ventures set name = 'Nihon Tea' where id = 'v_tea0000001'");
    expect(await schema.upTo("0008")).toEqual(["0008_venture_name_key_nfkd"]);
  });
});

describe("migration 0008 on two live names only it folds together", () => {
  const schema = upgradeSchema("upgrade_0008_clash_test", "0007");

  it("stops at 0007 until one is renamed", async () => {
    await writeVentures(schema, [
      ["v_fran000001", "Fran Labs", false],
      ["v_fran000002", "\uFF26\uFF52\uFF41\uFF4E Labs", false],
    ]);
    const error = await schema.upTo("0008").catch((failure) => failure);
    expect(error.message).toMatch(/0008_venture_name_key_nfkd.*ventures_name_key/);
    expect(await appliedIn("upgrade_0008_clash_test")).toBe("0007_venture_name_key");

    await schema.query("update ventures set name = 'Fran Labs Two' where id = 'v_fran000002'");
    expect(await schema.upTo("0008")).toEqual(["0008_venture_name_key_nfkd"]);
  });
});

describe("Postgres keys names as ventureNameKey does", () => {
  it.each(TRICKY_NAMES)("%s", async (name) => {
    await db.store.create("ventures", { id: "v_keycheck01", name });
    const { rows } = await db.sql.query("select name_key from ventures where id = 'v_keycheck01'");
    expect(rows[0].name_key).toBe(ventureNameKey(name) || null);
  });
});

describe("migration 0009 on ventures written before it", () => {
  const schema = upgradeSchema("upgrade_0009_test", "0009");

  it("approves the live ventures on show today, and leaves versions alone", async () => {
    await writeVentures(schema, [
      ["v_shown00001", "Shown Labs", false],
      ["v_shown00002", "Edited Labs", false],
      ["v_hidden0001", "Private Co", false],
      ["v_gone000001", "Gone Co", true],
    ]);
    await schema.query(
      "update ventures set show_on_site = true where id in ('v_shown00001', 'v_shown00002', 'v_gone000001')",
    );
    await schema.query("update ventures set tagline = 'Edited' where id = 'v_shown00002'");
    const before = await versionsOf("upgrade_0009_test");

    expect(await schema.upTo("0009")).toEqual(["0009_venture_site_approval"]);
    expect(await versionsOf("upgrade_0009_test")).toEqual(before);
    const { rows } = await db.sql.query(
      `select id, site_approved_at is not null as approved, site_approved_by,
         site_approved_by_account_id, site_approved_at >= updated_at as unchanged_since
       from upgrade_0009_test.ventures order by id`,
    );
    expect(rows).toEqual([
      {
        id: "v_gone000001",
        approved: false,
        site_approved_by: null,
        site_approved_by_account_id: null,
        unchanged_since: null,
      },
      {
        id: "v_hidden0001",
        approved: false,
        site_approved_by: null,
        site_approved_by_account_id: null,
        unchanged_since: null,
      },
      {
        id: "v_shown00001",
        approved: true,
        site_approved_by: "migration 0009",
        site_approved_by_account_id: null,
        unchanged_since: true,
      },
      {
        id: "v_shown00002",
        approved: true,
        site_approved_by: "migration 0009",
        site_approved_by_account_id: null,
        unchanged_since: true,
      },
    ]);

    const store = await schema.store();
    expect((await store.ping()).ok).toBe(true);
    expect(await store.get("ventures", "v_shown00002")).toMatchObject({
      tagline: "Edited",
      siteApprovedBy: "migration 0009",
      version: 3,
    });
    // A member's rename keeps the check the migration stamped, and the touch trigger is back.
    const renamed = await store.update(
      "ventures",
      "v_shown00001",
      { name: "Shown Labs Two" },
      { actor: "Fran Founder" },
    );
    expect(renamed).toMatchObject({ siteApprovedBy: "migration 0009", version: 3 });
    expect(renamed.updatedAt > renamed.siteApprovedAt).toBe(true);
  });
});

describe("migration 0010 on invites made before it", () => {
  const schema = upgradeSchema("upgrade_0010_test", "0010");

  it("leaves them without a code, and their links still work", async () => {
    const tokenHash = sha256Hex("an invite token from before codes");
    await schema.query(
      `insert into invites (id, token_hash, label, role, max_uses, expires_at)
       values ('inv_before0001', $1, 'Old link', 'member', 2, now() + interval '7 days')`,
      [tokenHash],
    );
    expect(await schema.upTo("0010")).toEqual(["0010_invite_codes"]);
    const store = await schema.store();
    expect(await store.invites.consume(tokenHash)).toMatchObject({
      id: "inv_before0001",
      uses: 1,
      hasCode: false,
      valid: true,
    });
  });
});

describe("production's upgrade: seed data at 0002, then 0003 to the newest in one go", () => {
  const schema = upgradeSchema("upgrade_from_0002_test", "0003");

  it("migrates the ventures and their founders whole", async () => {
    await schema.query(
      "insert into people (id, name, status) values ('p_founder001', 'Fran Founder', 'active')",
    );
    const ventures = [
      ["v_seed000001", "Seed Labs", "Fintech", "launched"],
      ["v_seed000002", "Señor Co.", "Health", "acquired"],
      ["v_seed000003", "Third Thing", null, null],
    ];
    for (const [id, name, category, stage] of ventures) {
      await schema.query(
        `insert into ventures (id, name, category, stage, created_by, updated_by)
         values ($1, $2, $3, $4, 'db:seed', 'db:seed')`,
        [id, name, category, stage],
      );
    }
    await schema.query(
      "insert into venture_founders (venture_id, person_id, position) values ($1, $2, 0)",
      ["v_seed000001", "p_founder001"],
    );

    const store = await schema.store();
    expect((await store.ping()).ok).toBe(true);
    expect(await store.get("ventures", "v_seed000001")).toMatchObject({
      sectors: ["Fintech"],
      status: null,
      founderIds: ["p_founder001"],
      showOnSite: false,
      version: 1,
    });
    expect(await store.get("ventures", "v_seed000002")).toMatchObject({
      sectors: ["Healthcare"],
      status: "acquired",
    });
    const { rows } = await db.sql.query(
      "select id, name_key from upgrade_from_0002_test.ventures order by id",
    );
    expect(rows).toEqual([
      { id: "v_seed000001", name_key: "seedlabs" },
      { id: "v_seed000002", name_key: "senorco" },
      { id: "v_seed000003", name_key: "thirdthing" },
    ]);
  });
});
