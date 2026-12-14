// The daily backup end to end on Postgres: the cron call writes what GET /admin/export returns,
// and that file restores into an empty database through the import. All names are made up.
import { describe, expect, it } from "vitest";
import { createFakeBlob } from "../helpers/blob.js";
import { createPortal, created, e2eDatabase } from "./helpers.js";

const db = e2eDatabase();
const CRON_SECRET = "cron-secret-for-tests-0123456789";

describe("GET /cron/backup", () => {
  it("backs up the database and the backup restores with the import", async () => {
    const blob = createFakeBlob();
    const portal = await createPortal({ CRON_SECRET }, { blob });
    const admin = await portal.admin();
    const big = await created(portal, admin, "people", { name: "Morgan Sample", status: "alumni" });
    await created(portal, admin, "people", {
      name: "Riley Sample",
      status: "active",
      bigId: big.id,
    });
    await created(portal, admin, "ventures", { name: "Sample Labs", founderIds: [big.id] });

    const result = await portal.call("GET", "cron/backup", {
      headers: { Authorization: `Bearer ${CRON_SECRET}`, "X-ENT-Portal": null },
    });
    expect(result.status).toBe(200);
    const backup = JSON.parse(blob.files.get(result.json.backup).body);
    expect(backup.collections.people.map((person) => person.name).sort()).toEqual([
      "Morgan Sample",
      "Riley Sample",
    ]);

    const exported = await portal.call("GET", "admin/export", { cookie: admin });
    expect(backup.collections).toEqual(exported.json.collections);

    const { rows } = await db.sql.query(
      "select tablename from pg_tables where schemaname = 'public' and tablename <> 'schema_migrations'",
    );
    await db.sql.query(`truncate ${rows.map((row) => `"${row.tablename}"`).join(", ")} cascade`);
    const restored = await portal.call("POST", "admin/import", {
      cookie: await portal.admin(),
      body: { collections: backup.collections },
    });
    expect(restored.status).toBe(200);
    const again = await portal.call("GET", "admin/export", { cookie: await portal.admin() });
    expect(again.json.collections.people.map((person) => person.name).sort()).toEqual([
      "Morgan Sample",
      "Riley Sample",
    ]);
    expect(again.json.collections.ventures[0].founderIds).toEqual([big.id]);
  });
});
