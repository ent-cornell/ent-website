// The semester update on both stores (lib/store/semester.js and the in-memory store): the same
// moves, the same audit entry, one run per day even when several run at once on Postgres, and
// an admin's check of the card on entcornell.com leaving with someone who becomes alumni. All
// data is made up.
import { describe, expect, it } from "vitest";
import { createStore } from "../../lib/store/index.js";
import { bothStores, id } from "./bothStores.js";
import { testDatabase } from "./helpers.js";

const db = testDatabase();
const actor = { actor: "Seed" };

async function seed(store) {
  await store.create("classes", { id: id("k", 1), name: "Xi", semester: "Fall 2026" }, actor);
  await store.create("classes", { id: id("k", 2), name: "Omicron" }, actor);
  const people = [
    { name: "Pledge One", status: "new_member", pledgeClass: "Xi", gradYear: 2030 },
    { name: "Pledge Late", status: "new_member", pledgeClass: "xi", gradYear: 2027 },
    { name: "Pledge Unset", status: "new_member", pledgeClass: "Omicron", gradYear: 2030 },
    { name: "Senior", status: "active", gradYear: 2027, showOnSite: true, siteApproved: true },
    { name: "Away Senior", status: "away", gradYear: 2027 },
    { name: "No Year", status: "active" },
    { name: "Junior", status: "active", gradYear: 2028 },
  ];
  for (const [index, fields] of people.entries()) {
    await store.create("people", { id: id("p", index + 1), ...fields }, actor);
  }
}

const statuses = async (store) =>
  Object.fromEntries((await store.list("people")).map((p) => [p.name, p.status]));

describe("semester update on both stores", () => {
  it("records the first day, then applies each later date once", async () => {
    const run = bothStores(db);
    const { memory, postgres } = await run(async (store, step) => {
      await seed(store);
      const approved = await store.get("people", id("p", 4));
      await step(() => approved.siteApprovedAt !== null);
      await step(() => store.people.semesterUpdate("2026-12-20"));
      await step(() => statuses(store));
      await step(() => store.people.semesterUpdate("2026-12-20"));
      await step(() => store.people.semesterUpdate("2027-06-01"));
      await step(() => statuses(store));
      await step(() => store.people.semesterUpdate("2027-06-02"));
      const senior = (await store.list("people")).find((p) => p.name === "Senior");
      await step(() => ({
        siteApprovedAt: senior.siteApprovedAt,
        updatedBy: senior.updatedBy,
      }));
      const log = await store.audit.list();
      await step(() =>
        log.map(({ actor: who, action, collection, details }) => ({
          who,
          action,
          collection,
          details,
        })),
      );
    });
    expect(memory).toEqual(postgres);
    const [wasApproved, first, before, again, applied, after, nextDay, senior, log] = postgres;
    expect(wasApproved).toBe(true);
    expect(first).toMatchObject({ ran: true, first: true, alumniIds: [], activeIds: [] });
    expect(Object.values(before).filter((s) => s === "alumni")).toHaveLength(0);
    expect(again.ran).toBe(false);
    expect(applied).toEqual({
      ran: true,
      first: false,
      alumniIds: [id("p", 2), id("p", 4), id("p", 5)],
      activeIds: [id("p", 1)],
      dates: ["2027-01-01", "2027-06-01"],
    });
    expect(after).toEqual({
      "Pledge One": "active",
      "Pledge Late": "alumni",
      "Pledge Unset": "new_member",
      Senior: "alumni",
      "Away Senior": "alumni",
      "No Year": "active",
      Junior: "active",
    });
    expect(nextDay).toMatchObject({ ran: true, alumniIds: [], activeIds: [], dates: [] });
    expect(senior).toEqual({
      siteApprovedAt: null,
      updatedBy: "semester update",
    });
    expect(log).toEqual([
      {
        who: "semester update",
        action: "people.semester",
        collection: "people",
        details: {
          alumni: [id("p", 2), id("p", 4), id("p", 5)],
          active: [id("p", 1)],
          dates: ["2027-01-01", "2027-06-01"],
        },
      },
    ]);
  });

  it("keeps an admin's later change and skips people moved since the read", async () => {
    const run = bothStores(db);
    const { memory, postgres } = await run(async (store, step) => {
      await seed(store);
      await store.people.semesterUpdate("2027-05-31");
      await store.people.semesterUpdate("2027-06-01");
      await store.update("people", id("p", 4), { status: "active" }, { actor: "Admin" });
      await step(() => store.people.semesterUpdate("2028-06-01"));
      await step(() => store.get("people", id("p", 4)).then((p) => [p.status, p.siteApprovedAt]));
    });
    expect(memory).toEqual(postgres);
    expect(postgres[0]).toMatchObject({ alumniIds: [id("p", 7)], activeIds: [] });
    // Back from alumni, the card shows again with no check, so the Admin page lists it as new.
    expect(postgres[1]).toEqual(["active", null]);
  });
});

describe("semester update on Postgres", () => {
  it("lets only one of several instances apply a day", async () => {
    await seed(db.store);
    await db.store.people.semesterUpdate("2027-05-31");
    const instances = Array.from({ length: 4 }, () =>
      createStore({ connectionString: process.env.DATABASE_URL }),
    );
    try {
      const results = await Promise.all(
        instances.map((store) => store.people.semesterUpdate("2027-06-01")),
      );
      expect(results.filter((result) => result.ran)).toHaveLength(1);
      const { rows } = await db.sql.query(
        "select count(*)::int as n from audit_log where action = 'people.semester'",
      );
      expect(rows[0].n).toBe(1);
      const stored = await db.sql.query(
        "select value #>> '{}' as day from settings where key = 'semester_last_run'",
      );
      expect(stored.rows[0].day).toBe("2027-06-01");
    } finally {
      await Promise.all(instances.map((store) => store.close()));
    }
  });

  it("lets only one of several first runs record the day", async () => {
    const instances = Array.from({ length: 3 }, () =>
      createStore({ connectionString: process.env.DATABASE_URL }),
    );
    try {
      const results = await Promise.all(
        instances.map((store) => store.people.semesterUpdate("2026-12-14")),
      );
      expect(results.filter((result) => result.first)).toHaveLength(1);
    } finally {
      await Promise.all(instances.map((store) => store.close()));
    }
  });

  it("skips, without waiting, a day another instance is running", async () => {
    await seed(db.store);
    await db.store.people.semesterUpdate("2027-05-31");
    const holder = await db.sql.connect();
    try {
      await holder.query("begin");
      await holder.query("select 1 from settings where key = 'semester_last_run' for update");
      const started = Date.now();
      const result = await db.store.people.semesterUpdate("2027-06-01");
      expect(Date.now() - started).toBeLessThan(1500);
      expect(result).toMatchObject({ ran: false, busy: true });
    } finally {
      await holder.query("rollback");
      holder.release();
    }
    expect(await db.store.people.semesterUpdate("2027-06-01")).toMatchObject({ ran: true });
  });

  it("gives up on a person row locked for too long instead of waiting on it", async () => {
    await seed(db.store);
    await db.store.people.semesterUpdate("2027-05-31");
    const holder = await db.sql.connect();
    try {
      await holder.query("begin");
      await holder.query("select 1 from people where id = $1 for update", [id("p", 4)]);
      const started = Date.now();
      await expect(db.store.people.semesterUpdate("2027-06-01")).rejects.toThrow(/lock timeout/);
      expect(Date.now() - started).toBeLessThan(6000);
    } finally {
      await holder.query("rollback");
      holder.release();
    }
    const stored = await db.sql.query(
      "select value #>> '{}' as day from settings where key = 'semester_last_run'",
    );
    expect(stored.rows[0].day).toBe("2027-05-31");
  }, 15000);

  it("leaves settings.get as it was", async () => {
    await db.store.people.semesterUpdate("2026-12-14");
    expect(await db.store.settings.get()).toEqual({
      announcement: null,
      passwordHash: null,
      adminPasswordHash: null,
      sessionEpoch: 0,
    });
  });
});
