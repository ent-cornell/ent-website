import { afterEach, describe, expect, it, vi } from "vitest";
import { BACKUPS_KEPT, backupName } from "../../lib/backup.js";
import { createTestApp } from "../helpers/app.js";
import { createFakeBlob } from "../helpers/blob.js";

const CRON_SECRET = "cron-secret-for-tests-0123456789";
const bearer = (secret) => ({ Authorization: `Bearer ${secret}`, "X-ENT-Portal": null });

async function backupApp({ secret = CRON_SECRET, blob = createFakeBlob() } = {}) {
  const app = await createTestApp({ env: { CRON_SECRET: secret }, blob });
  return { app, blob };
}

function backupsIn(blob) {
  return [...blob.files.keys()].filter((name) => name.startsWith("backups/ent-portal-")).sort();
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe("GET /cron/backup", () => {
  it("writes the same JSON as GET /admin/export to a private blob named after the time", async () => {
    const { app, blob } = await backupApp();
    const admin = await app.adminAccount();
    await app.addPerson({ name: "Avery Example", email: "avery@example.com", hidden: true });
    await app.addRecord("ventures", { name: "Example Venture" });

    const result = await app.call("GET", "cron/backup", { headers: bearer(CRON_SECRET) });
    expect(result.status).toBe(200);
    expect(result.json).toEqual({
      ok: true,
      backup: "backups/ent-portal-2026-12-13T150000Z.json",
      deleted: 0,
    });

    const file = blob.files.get("backups/ent-portal-2026-12-13T150000Z.json");
    expect(file.options).toMatchObject({
      access: "private",
      contentType: "application/json",
      addRandomSuffix: false,
      allowOverwrite: false,
    });
    const exported = await app.call("GET", "admin/export", { cookie: admin.cookie });
    expect(JSON.parse(file.body)).toEqual(exported.json);
    expect(JSON.parse(file.body).collections.people.map((person) => person.name)).toEqual(
      expect.arrayContaining(["Avery Example"]),
    );
  });

  it("keeps the newest 35 backups and leaves other files alone", async () => {
    const blob = createFakeBlob({ pageSize: 7 });
    for (let day = 1; day <= 40; day += 1) {
      blob.add(backupName(new Date(Date.UTC(2026, 9, day, 8, 0, 0))));
    }
    blob.add("backups/restore-notes.txt");
    blob.add("photos/logo.png");
    const { app } = await backupApp({ blob });

    const result = await app.call("GET", "cron/backup", { headers: bearer(CRON_SECRET) });
    expect(result.status).toBe(200);
    expect(result.json.deleted).toBe(6);

    const kept = backupsIn(blob);
    expect(kept).toHaveLength(BACKUPS_KEPT);
    expect(kept[0]).toBe("backups/ent-portal-2026-10-07T080000Z.json");
    expect(kept.at(-1)).toBe("backups/ent-portal-2026-12-13T150000Z.json");
    expect(blob.files.has("backups/restore-notes.txt")).toBe(true);
    expect(blob.files.has("photos/logo.png")).toBe(true);
  });

  it("deletes nothing while there are 35 backups or fewer", async () => {
    const blob = createFakeBlob();
    for (let day = 1; day <= BACKUPS_KEPT - 1; day += 1) {
      blob.add(backupName(new Date(Date.UTC(2026, 10, day, 8, 0, 0))));
    }
    const { app } = await backupApp({ blob });
    const result = await app.call("GET", "cron/backup", { headers: bearer(CRON_SECRET) });
    expect(result.json.deleted).toBe(0);
    expect(backupsIn(blob)).toHaveLength(BACKUPS_KEPT);
  });

  it("refuses every request while CRON_SECRET is unset or too short", async () => {
    const errors = vi.spyOn(console, "error").mockImplementation(() => {});
    // null leaves CRON_SECRET unset (undefined would take backupApp's default secret).
    for (const secret of [null, "", "short-secret"]) {
      const { app, blob } = await backupApp({ secret });
      for (const sent of [undefined, "", "short-secret", "undefined", "null"]) {
        const headers = sent === undefined ? { "X-ENT-Portal": null } : bearer(sent);
        const result = await app.call("GET", "cron/backup", { headers });
        expect(result.status).toBe(401);
        expect(result.json.error.code).toBe("unauthenticated");
      }
      expect(blob.files.size).toBe(0);
    }
    // Logged once per instance (each app here), not on every request anyone sends.
    expect(errors.mock.calls).toEqual(
      Array(3).fill(["portal: backup refused: CRON_SECRET is missing or too short"]),
    );
  });

  it("refuses a missing or wrong Authorization header", async () => {
    const { app, blob } = await backupApp();
    for (const authorization of [
      null,
      CRON_SECRET,
      `Basic ${CRON_SECRET}`,
      `Bearer ${CRON_SECRET}x`,
      `bearer ${CRON_SECRET}`,
      "Bearer ",
    ]) {
      const result = await app.call("GET", "cron/backup", {
        headers: { Authorization: authorization, "X-ENT-Portal": null },
      });
      expect(result.status).toBe(401);
    }
    expect(blob.files.size).toBe(0);
  });

  it("takes no session: an admin cookie without the secret is refused", async () => {
    const { app } = await backupApp();
    const admin = await app.adminAccount();
    const result = await app.call("GET", "cron/backup", { cookie: admin.cookie });
    expect(result.status).toBe(401);
  });

  it("answers only GET", async () => {
    const { app } = await backupApp();
    const result = await app.call("POST", "cron/backup", {
      headers: { ...bearer(CRON_SECRET), Origin: "https://www.entcornell.com" },
    });
    expect(result.status).toBe(405);
    expect(result.headers.get("allow")).toBe("GET, OPTIONS");
  });

  it.each([
    ["put", "put:FakeBlobError", 2],
    ["list", "prune:FakeBlobError", 3],
    ["del", "prune:FakeBlobError", 40],
  ])(
    "logs only a code when %s fails, and never prunes before the backup is saved",
    async (fail, code, left) => {
      const errors = vi.spyOn(console, "error").mockImplementation(() => {});
      const blob = createFakeBlob({ fail });
      const count = fail === "del" ? 39 : 2;
      for (let day = 1; day <= count; day += 1) {
        blob.add(backupName(new Date(Date.UTC(2026, 9, day, 8, 0, 0))));
      }
      const { app } = await backupApp({ blob });

      const result = await app.call("GET", "cron/backup", { headers: bearer(CRON_SECRET) });
      expect(result.status).toBe(500);
      expect(result.json.error.code).toBe("backup_failed");
      expect(backupsIn(blob)).toHaveLength(left);

      const logged = errors.mock.calls.map((args) => args.join(" ")).join("\n");
      expect(logged).toContain(`portal: backup failed (${code})`);
      expect(logged).not.toMatch(/Vercel Blob|https:|secret/i);
    },
  );

  it("logs the export stage when the database fails", async () => {
    const errors = vi.spyOn(console, "error").mockImplementation(() => {});
    const blob = createFakeBlob();
    const { app } = await backupApp({ blob });
    vi.spyOn(app.store, "exportAll").mockRejectedValue(
      Object.assign(new Error("connection to db.example failed"), { code: "ECONNREFUSED" }),
    );
    const result = await app.call("GET", "cron/backup", { headers: bearer(CRON_SECRET) });
    expect(result.status).toBe(500);
    expect(blob.files.size).toBe(0);
    const logged = errors.mock.calls.map((args) => args.join(" ")).join("\n");
    expect(logged).toContain("portal: backup failed (export:ECONNREFUSED)");
    expect(logged).not.toContain("db.example");
  });
});

describe("backupName", () => {
  it("puts the UTC date and time in a name that sorts in time order", () => {
    expect(backupName(new Date("2026-12-13T09:05:12.345Z"))).toBe(
      "backups/ent-portal-2026-12-13T090512Z.json",
    );
    const names = ["2026-01-02T00:00:00Z", "2025-12-31T23:59:59Z", "2026-01-01T12:00:00Z"].map(
      (iso) => backupName(new Date(iso)),
    );
    expect([...names].sort()).toEqual([names[1], names[2], names[0]]);
  });
});
