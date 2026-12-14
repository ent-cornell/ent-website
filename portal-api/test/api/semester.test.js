// The semester update's rules (lib/semester.js) and how the API runs them: on the first request
// of each day, once, with a failed run never failing the request. All data here is made up.
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  classKey,
  dayInNewYork,
  planSemester,
  semesterAuditEntry,
  semesterEnd,
  semesterForNewClass,
} from "../../lib/semester.js";
import { createTestApp } from "../helpers/app.js";

const person = (id, status, fields = {}) => ({
  id,
  status,
  gradYear: null,
  pledgeClass: null,
  ...fields,
});

function plan({ people = [], classes = [], lastRun = "2026-12-01", today }) {
  return planSemester({ people, classes, lastRun, today });
}

describe("the day in America/New_York", () => {
  it("turns at midnight in Ithaca, not at midnight UTC", () => {
    // EDT is UTC-4: 03:59 UTC on June 1 is still May 31 there.
    expect(dayInNewYork(new Date("2027-06-01T03:59:59Z"))).toBe("2027-05-31");
    expect(dayInNewYork(new Date("2027-06-01T04:00:00Z"))).toBe("2027-06-01");
    // EST is UTC-5 in January.
    expect(dayInNewYork(new Date("2027-01-01T04:59:59Z"))).toBe("2026-12-31");
    expect(dayInNewYork(new Date("2027-01-01T05:00:00Z"))).toBe("2027-01-01");
  });
});

describe("semester ends", () => {
  it("reads Fall, Spring and Summer in any case and skips anything else", () => {
    expect(semesterEnd("Fall 2026")).toBe("2027-01-01");
    expect(semesterEnd("spring 2027")).toBe("2027-06-01");
    expect(semesterEnd(" SUMMER 2027 ")).toBe("2027-09-01");
    expect(semesterEnd("")).toBeNull();
    expect(semesterEnd(null)).toBeNull();
    expect(semesterEnd("Fall")).toBeNull();
    expect(semesterEnd("Autumn 2026")).toBeNull();
    expect(semesterEnd("Fall '26")).toBeNull();
  });
});

describe("classKey", () => {
  it("matches class names in any case and with any spacing", () => {
    expect(classKey("  Alpha   Beta ")).toBe(classKey("alpha beta"));
    expect(classKey("Xi\tClass")).toBe("xi class");
  });
});

describe("semesterForNewClass", () => {
  it("suggests the next semester a class can still finish, never one that has ended", () => {
    expect(semesterForNewClass("2026-12-14")).toBe("Spring 2027");
    expect(semesterForNewClass("2027-01-02")).toBe("Spring 2027");
    expect(semesterForNewClass("2027-05-31")).toBe("Spring 2027");
    expect(semesterForNewClass("2027-06-01")).toBe("Fall 2027");
    expect(semesterForNewClass("2027-08-20")).toBe("Fall 2027");
    expect(semesterForNewClass("2027-11-30")).toBe("Fall 2027");
    for (const day of ["2026-12-01", "2027-03-01", "2027-07-01", "2027-10-01"]) {
      expect(semesterEnd(semesterForNewClass(day)) > day).toBe(true);
    }
  });
});

describe("planSemester", () => {
  const xi = { name: "Xi", semester: "Fall 2026" };
  const newMember = person("p_new", "new_member", { pledgeClass: "Xi", gradYear: 2030 });

  it("changes nobody on the first run", () => {
    const result = planSemester({
      people: [newMember, person("p_senior", "active", { gradYear: 2026 })],
      classes: [xi],
      lastRun: null,
      today: "2027-06-01",
    });
    expect(result).toEqual({ first: true, alumniIds: [], activeIds: [], dates: [] });
  });

  it("turns a class's new members active on the day its Fall semester ends, not before", () => {
    expect(plan({ people: [newMember], classes: [xi], today: "2026-12-31" }).activeIds).toEqual([]);
    expect(plan({ people: [newMember], classes: [xi], today: "2027-01-01" })).toEqual({
      first: false,
      alumniIds: [],
      activeIds: ["p_new"],
      dates: ["2027-01-01"],
    });
  });

  it("applies a date once: a run after it changes nobody", () => {
    const later = plan({
      people: [newMember],
      classes: [xi],
      lastRun: "2027-01-01",
      today: "2027-01-02",
    });
    expect(later.activeIds).toEqual([]);
    expect(later.dates).toEqual([]);
  });

  it("matches the class name in any case and ignores other classes' new members", () => {
    const people = [
      person("p_a", "new_member", { pledgeClass: " xi " }),
      person("p_b", "new_member", { pledgeClass: "Omicron" }),
      person("p_c", "new_member"),
    ];
    const classes = [xi, { name: "Omicron", semester: "Spring 2027" }];
    expect(plan({ people, classes, today: "2027-01-01" }).activeIds).toEqual(["p_a"]);
  });

  it("ends Spring on June 1 and Summer on September 1", () => {
    const people = [
      person("p_spring", "new_member", { pledgeClass: "Omicron" }),
      person("p_summer", "new_member", { pledgeClass: "Pi" }),
    ];
    const classes = [
      { name: "Omicron", semester: "Spring 2027" },
      { name: "Pi", semester: "Summer 2027" },
    ];
    const args = { people, classes, lastRun: "2027-05-01" };
    expect(plan({ ...args, today: "2027-05-31" }).activeIds).toEqual([]);
    expect(plan({ ...args, today: "2027-06-01" }).activeIds).toEqual(["p_spring"]);
    expect(plan({ ...args, today: "2027-08-31" }).activeIds).toEqual(["p_spring"]);
    expect(plan({ ...args, today: "2027-09-01" }).activeIds).toEqual(["p_spring", "p_summer"]);
  });

  it("skips a class with no semester or one that does not parse", () => {
    const people = [
      person("p_a", "new_member", { pledgeClass: "Xi" }),
      person("p_b", "new_member", { pledgeClass: "Omicron" }),
    ];
    const classes = [{ name: "Xi" }, { name: "Omicron", semester: "next fall" }];
    expect(plan({ people, classes, lastRun: "2020-01-01", today: "2030-01-01" }).activeIds).toEqual(
      [],
    );
  });

  it("makes current members alumni on June 1 of their gradYear", () => {
    const people = [
      person("p_active", "active", { gradYear: 2027 }),
      person("p_away", "away", { gradYear: 2027 }),
      person("p_alum", "alumni", { gradYear: 2027 }),
      person("p_next", "active", { gradYear: 2028 }),
    ];
    const args = { people, lastRun: "2027-05-01" };
    expect(plan({ ...args, today: "2027-05-31" }).alumniIds).toEqual([]);
    const result = plan({ ...args, today: "2027-06-01" });
    expect(result.alumniIds).toEqual(["p_active", "p_away"]);
    expect(result.dates).toEqual(["2027-06-01"]);
  });

  it("never changes people with no gradYear", () => {
    const people = [person("p_a", "active"), person("p_b", "away")];
    expect(plan({ people, lastRun: "2020-01-01", today: "2030-12-31" }).alumniIds).toEqual([]);
  });

  it("graduates a new member whose class ends the same day, after making them active", () => {
    const senior = person("p_late", "new_member", { pledgeClass: "Omicron", gradYear: 2027 });
    const result = plan({
      people: [senior],
      classes: [{ name: "Omicron", semester: "Spring 2027" }],
      lastRun: "2027-05-31",
      today: "2027-06-01",
    });
    expect(result).toEqual({
      first: false,
      alumniIds: ["p_late"],
      activeIds: [],
      dates: ["2027-06-01"],
    });
  });

  it("applies every date a run skipped over, and only those", () => {
    const people = [
      person("p_xi", "new_member", { pledgeClass: "Xi", gradYear: 2029 }),
      person("p_2027", "active", { gradYear: 2027 }),
      person("p_2028", "active", { gradYear: 2028 }),
      person("p_2026", "active", { gradYear: 2026 }),
    ];
    const result = plan({ people, classes: [xi], lastRun: "2026-12-20", today: "2027-07-04" });
    expect(result.activeIds).toEqual(["p_xi"]);
    expect(result.alumniIds).toEqual(["p_2027"]);
    expect(result.dates).toEqual(["2027-01-01", "2027-06-01"]);
  });

  it("keeps an admin's later change: a senior kept active is not moved again", () => {
    // June 1 2027 already ran; an admin moved the senior back to active afterwards.
    const people = [person("p_fifth", "active", { gradYear: 2027 })];
    expect(plan({ people, lastRun: "2027-06-01", today: "2027-12-31" }).alumniIds).toEqual([]);
    expect(plan({ people, lastRun: "2027-06-01", today: "2028-06-01" }).alumniIds).toEqual([]);
  });

  it("does nothing when the stored day is today or later", () => {
    const people = [person("p_a", "active", { gradYear: 2027 })];
    expect(plan({ people, lastRun: "2027-06-01", today: "2027-06-01" }).dates).toEqual([]);
    expect(plan({ people, lastRun: "2027-06-02", today: "2027-06-01" }).alumniIds).toEqual([]);
  });

  it("describes a run in one audit entry", () => {
    expect(
      semesterAuditEntry({ alumniIds: ["p_a"], activeIds: ["p_b"], dates: ["2027-06-01"] }),
    ).toEqual({
      actor: "semester update",
      action: "people.semester",
      collection: "people",
      details: { alumni: ["p_a"], active: ["p_b"], dates: ["2027-06-01"] },
    });
  });
});

describe("the API runs the semester update", () => {
  afterEach(() => vi.restoreAllMocks());

  it("records today on the first request and changes nobody", async () => {
    const app = await createTestApp({ now: new Date("2027-06-01T16:00:00Z") });
    const senior = await app.addPerson({ gradYear: 2027 });
    await app.call("GET", "auth/session");
    expect(app.store.semesterTest.lastRun).toBe("2027-06-01");
    expect((await app.store.get("people", senior.id)).status).toBe("active");
  });

  it("applies the day's rules before the first request of the day, once, with an audit entry", async () => {
    const app = await createTestApp({ now: new Date("2027-05-31T16:00:00Z") });
    const admin = await app.adminAccount();
    await app.call("GET", "bootstrap", { cookie: admin.cookie });
    await app.addRecord("classes", { name: "Omicron", semester: "Spring 2027" });
    const pledge = await app.addPerson({
      status: "new_member",
      pledgeClass: "Omicron",
      gradYear: 2030,
    });
    const senior = await app.addPerson({ gradYear: 2027 });
    const kept = await app.addPerson({ status: "alumni", gradYear: 2020 });

    app.advance(12 * 3600); // 04:00 UTC on June 1: midnight in Ithaca.
    const spy = vi.spyOn(app.store.people, "semesterUpdate");
    const reply = await app.call("GET", "bootstrap", { cookie: admin.cookie });
    expect(reply.status).toBe(200);
    const statuses = Object.fromEntries(reply.json.people.map((p) => [p.id, p.status]));
    expect(statuses[pledge.id]).toBe("active");
    expect(statuses[senior.id]).toBe("alumni");
    expect(statuses[kept.id]).toBe("alumni");

    await app.call("GET", "bootstrap", { cookie: admin.cookie });
    expect(spy).toHaveBeenCalledTimes(1);

    const audit = await app.call("GET", "admin/audit", { cookie: admin.cookie });
    const entries = audit.json.entries.filter((entry) => entry.action === "people.semester");
    expect(entries).toHaveLength(1);
    expect(entries[0]).toMatchObject({
      actor: "semester update",
      accountId: null,
      details: { alumni: [senior.id], active: [pledge.id], dates: ["2027-06-01"] },
    });
  });

  it("keeps an admin's change after the day ran", async () => {
    const app = await createTestApp({ now: new Date("2027-05-31T16:00:00Z") });
    const admin = await app.adminAccount();
    const senior = await app.addPerson({ gradYear: 2027 });
    await app.call("GET", "me", { cookie: admin.cookie });
    app.advance(24 * 3600);
    await app.call("GET", "me", { cookie: admin.cookie });
    const moved = await app.store.get("people", senior.id);
    expect(moved.status).toBe("alumni");
    await app.store.update("people", senior.id, { status: "active" }, { actor: "Admin" });
    app.advance(24 * 3600);
    await app.call("GET", "me", { cookie: admin.cookie });
    expect((await app.store.get("people", senior.id)).status).toBe("active");
  });

  it("waits a few minutes after a failed run before it tries again on that instance", async () => {
    const app = await createTestApp({ now: new Date("2027-05-31T16:00:00Z") });
    await app.call("GET", "auth/session");
    app.advance(24 * 3600);
    vi.spyOn(console, "error").mockImplementation(() => {});
    app.store.semesterTest.fail();
    const spy = vi.spyOn(app.store.people, "semesterUpdate");
    await app.call("GET", "auth/session");
    await app.call("GET", "auth/session");
    app.advance(60);
    await app.call("GET", "auth/session");
    expect(spy).toHaveBeenCalledTimes(1);
    app.advance(5 * 60);
    await app.call("GET", "auth/session");
    expect(spy).toHaveBeenCalledTimes(2);
  });

  it("asks again on the next request when another instance was mid-run", async () => {
    const app = await createTestApp({ now: new Date("2027-05-31T16:00:00Z") });
    await app.call("GET", "auth/session");
    app.advance(24 * 3600);
    const original = app.store.people.semesterUpdate;
    const spy = vi
      .spyOn(app.store.people, "semesterUpdate")
      .mockResolvedValueOnce({ ran: false, busy: true, alumniIds: [], activeIds: [], dates: [] })
      .mockImplementation(original);
    await app.call("GET", "auth/session");
    await app.call("GET", "auth/session");
    await app.call("GET", "auth/session");
    expect(spy).toHaveBeenCalledTimes(2);
  });

  it("serves the request when the run fails, and tries again on the next one", async () => {
    const app = await createTestApp({ now: new Date("2027-05-31T16:00:00Z") });
    const senior = await app.addPerson({ gradYear: 2027 });
    await app.call("GET", "auth/session");
    app.advance(24 * 3600);
    const logged = vi.spyOn(console, "error").mockImplementation(() => {});
    app.store.semesterTest.fail();
    const reply = await app.call("GET", "auth/session");
    expect(reply.status).toBe(200);
    expect(logged).toHaveBeenCalledWith(expect.stringContaining("semester update failed"));
    expect((await app.store.get("people", senior.id)).status).toBe("active");

    app.store.semesterTest.fail(false);
    app.advance(5 * 60);
    await app.call("GET", "auth/session");
    expect((await app.store.get("people", senior.id)).status).toBe("alumni");
  });

  it("applies a day once when two instances share the store", async () => {
    const first = await createTestApp({ now: new Date("2027-05-31T16:00:00Z") });
    const senior = await first.addPerson({ gradYear: 2027 });
    await first.call("GET", "auth/session");
    first.advance(24 * 3600);
    const second = await createTestApp({ store: first.store, now: first.now() });
    await Promise.all([first.call("GET", "auth/session"), second.call("GET", "auth/session")]);
    expect((await first.store.get("people", senior.id)).status).toBe("alumni");
    const log = await first.store.audit.list();
    expect(log.filter((entry) => entry.action === "people.semester")).toHaveLength(1);
  });
});
