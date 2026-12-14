// GET /public/people and GET /public/people/:id/photo: the feed of the public Brothers page, which
// lists the current members who chose to show their card and an admin approved, and the rules a
// member's own changes follow. All names here are made up.
import { describe, expect, it } from "vitest";
import { SESSION_COOKIE } from "../../lib/auth/session.js";
import { ADMIN_PASSWORD, BROTHER_PASSWORD, createTestApp } from "../helpers/app.js";

const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 4, 5, 6]);
const PHOTO = "P".repeat(22);
const OTHER = "Q".repeat(22);
const PUBLIC_CACHE = "public, max-age=60, s-maxage=300";

const visit = (app, route, options = {}) =>
  app.call("GET", route, { ...options, headers: { "X-ENT-Portal": null, ...options.headers } });

const SHOWN = { showOnSite: true, siteApproved: true };

async function portal() {
  const app = await createTestApp();
  await app.store.photos.put({ id: PHOTO, contentType: "image/png", bytes: PNG });
  await app.store.photos.put({ id: OTHER, contentType: "image/png", bytes: PNG });
  const ada = await app.addPerson({
    name: "Ada Example",
    status: "active",
    pledgeClass: "Xi",
    gradYear: 2028,
    email: "ada@example.com",
    netid: "ae123",
    majors: "Computer Science",
    minors: "Business",
    involvement: "Robotics team",
    hobbies: "Chess",
    bio: "A private bio.",
    currentCompany: "Example Co",
    photo: `upload:${PHOTO}`,
    photoFocus: 30,
    siteRole: "President",
    siteRoleOrder: 1,
    siteNote: "Director of Examples",
    siteOrder: 2,
    showEmailOnSite: true,
    ...SHOWN,
  });
  const bo = await app.addPerson({
    name: "Bo Example",
    status: "new_member",
    email: "bo@example.com",
    photo: "/headshots-fall2026/bo.webp",
    ...SHOWN,
  });
  const cy = await app.addPerson({ name: "Cy Away", status: "away", ...SHOWN });
  // Left out: not shown, waiting, alumni, hidden, deleted.
  const off = await app.addPerson({ name: "Off Example", photo: `upload:${OTHER}` });
  const waiting = await app.addPerson({
    name: "Wai Ting",
    showOnSite: true,
    photo: `upload:${OTHER}`,
  });
  const alum = await app.addPerson({ name: "Al Alum", status: "alumni", ...SHOWN });
  const hidden = await app.addPerson({ name: "Hal Hidden", hidden: true, ...SHOWN });
  const gone = await app.addPerson({ name: "Dee Deleted", ...SHOWN });
  await app.store.softDelete("people", gone.id, { actor: "Admin" });
  return { app, ada, bo, cy, off, waiting, alum, hidden, gone };
}

describe("GET /public/people", () => {
  it("lists the current members shown and approved, by name, with only their card", async () => {
    const { app, ada, bo, cy } = await portal();
    const result = await visit(app, "public/people");
    expect(result.status).toBe(200);
    expect(result.json).toEqual({
      people: [
        {
          id: ada.id,
          name: "Ada Example",
          pledgeClass: "Xi",
          gradYear: 2028,
          majors: "Computer Science",
          minors: "Business",
          involvement: "Robotics team",
          hobbies: "Chess",
          siteRole: "President",
          siteRoleOrder: 1,
          siteNote: "Director of Examples",
          siteOrder: 2,
          photoFocus: 30,
          photoUrl: `/api/portal/public/people/${ada.id}/photo`,
          email: "ada@example.com",
        },
        expect.objectContaining({
          id: bo.id,
          name: "Bo Example",
          photoUrl: "/headshots-fall2026/bo.webp",
          email: null,
          siteRole: null,
        }),
        expect.objectContaining({ id: cy.id, name: "Cy Away", photoUrl: null }),
      ],
    });
    expect(result.headers.get("cache-control")).toBe(PUBLIC_CACHE);
    expect(result.headers.getSetCookie()).toEqual([]);
  });

  it("never carries anyone left out, an email they keep private, or private fields", async () => {
    const { app } = await portal();
    const text = (await visit(app, "public/people")).bytes.toString("utf8");
    for (const absent of [
      "Off Example",
      "Wai Ting",
      "Al Alum",
      "Hal Hidden",
      "Dee Deleted",
      "bo@example.com",
      "ae123",
      "A private bio.",
      "Example Co",
      "upload:",
      "status",
      "siteApproved",
      "version",
      "createdBy",
    ]) {
      expect(text).not.toContain(absent);
    }
  });

  it("answers everyone the same, without reading or clearing a session", async () => {
    const { app } = await portal();
    const visitor = await visit(app, "public/people");
    const stale = await visit(app, "public/people", { cookie: `${SESSION_COOKIE}=nope` });
    const { cookie } = await app.adminAccount();
    const admin = await app.call("GET", "public/people", { cookie });
    for (const result of [stale, admin]) {
      expect(result.status).toBe(200);
      expect(result.json.people.map((person) => person.id)).toEqual(
        visitor.json.people.map((person) => person.id),
      );
      expect(result.headers.get("cache-control")).toBe(PUBLIC_CACHE);
      expect(result.headers.getSetCookie()).toEqual([]);
    }
  });

  it("answers an empty list when nobody is shown, and only reads", async () => {
    const app = await createTestApp();
    await app.addPerson({ name: "Private Example" });
    expect((await visit(app, "public/people")).json).toEqual({ people: [] });
    expect((await app.call("POST", "public/people", { body: {} })).status).toBe(405);
  });
});

describe("GET /public/people/:id/photo", () => {
  it("serves the uploaded photo of a person the feed lists", async () => {
    const { app, ada } = await portal();
    const result = await visit(app, `public/people/${ada.id}/photo`);
    expect(result.status).toBe(200);
    expect(result.bytes.equals(PNG)).toBe(true);
    expect(result.headers.get("content-type")).toBe("image/png");
    expect(result.headers.get("cache-control")).toBe(PUBLIC_CACHE);
    expect(result.headers.get("cross-origin-resource-policy")).toBe("same-origin");
  });

  it("answers 404 for anyone the feed leaves out, a site path, a bad id or an unknown one", async () => {
    const { app, bo, off, waiting, alum, hidden, gone } = await portal();
    await app.store.update("people", alum.id, { photo: `upload:${OTHER}` }, { actor: "Admin" });
    await app.store.update("people", hidden.id, { photo: `upload:${OTHER}` }, { actor: "Admin" });
    for (const id of [
      bo.id,
      off.id,
      waiting.id,
      alum.id,
      hidden.id,
      gone.id,
      "p_unknown000",
      "x",
    ]) {
      expect([id, (await visit(app, `public/people/${id}/photo`)).status]).toEqual([id, 404]);
    }
  });

  it("stops serving the photo once the member turns their card off", async () => {
    const { app, ada } = await portal();
    await app.store.update("people", ada.id, { showOnSite: false }, { actor: "Ada Example" });
    expect((await visit(app, `public/people/${ada.id}/photo`)).status).toBe(404);
  });
});

describe("a member's own card", () => {
  it("shows once they turn it on and an admin approves it, and leaves at once when they turn it off", async () => {
    const app = await createTestApp();
    const { cookie, person } = await app.member({ person: { name: "Mo Member" } });
    const admin = await app.adminAccount();
    const names = async () =>
      (await visit(app, "public/people")).json.people.map((item) => item.name);

    const on = await app.call("PATCH", "me/profile", {
      cookie,
      body: { showOnSite: true, photoFocus: 20, showEmailOnSite: false },
    });
    expect(on.status).toBe(200);
    expect(on.json.person).toMatchObject({ showOnSite: true, photoFocus: 20, siteApproved: false });
    expect(await names()).toEqual([]);

    const approved = await app.call("PATCH", `people/${person.id}`, {
      cookie: admin.cookie,
      body: { siteApproved: true, siteRole: "Treasurer", siteRoleOrder: 3 },
    });
    expect(approved.json.item).toMatchObject({ siteApproved: true, siteRole: "Treasurer" });
    expect(await names()).toEqual(["Mo Member"]);

    // Other changes keep the approval.
    await app.call("PATCH", "me/profile", { cookie, body: { hobbies: "Sailing", photoFocus: 60 } });
    expect(await names()).toEqual(["Mo Member"]);

    await app.call("PATCH", "me/profile", { cookie, body: { showOnSite: false } });
    expect(await names()).toEqual([]);
    await app.call("PATCH", "me/profile", { cookie, body: { showOnSite: true } });
    expect(await names()).toEqual(["Mo Member"]);
  });

  it("goes back to an admin after a new name, a new photo, a new pledge class or turning the email on", async () => {
    const app = await createTestApp();
    const { cookie, person } = await app.member({
      person: { name: "Mo Member", email: "mo@example.com", ...SHOWN },
    });
    const admin = await app.adminAccount();
    const approve = () =>
      app.call("PATCH", `people/${person.id}`, {
        cookie: admin.cookie,
        body: { siteApproved: true },
      });
    for (const body of [
      { name: "Mo Renamed" },
      { photo: "/headshots-fall2026/mo.webp" },
      { pledgeClass: "Visit example.com today" },
      { showEmailOnSite: true },
    ]) {
      const changed = await app.call("PATCH", "me/profile", { cookie, body });
      expect([body, changed.json.person.siteApproved]).toEqual([body, false]);
      const log = await app.store.audit.list({ limit: 1 });
      expect(log[0].details.changed).toContain("siteApproved");
      await approve();
    }
    // An admin's change keeps it.
    const renamed = await app.call("PATCH", `people/${person.id}`, {
      cookie: admin.cookie,
      body: { name: "Mo Admin Renamed" },
    });
    expect(renamed.json.item.siteApproved).toBe(true);
  });

  it("goes back to an admin when a member moves their own status back to a shown one", async () => {
    const app = await createTestApp();
    const { cookie, person } = await app.member({
      person: { name: "Al Alum", status: "alumni", email: "al@example.com", ...SHOWN },
    });
    const names = async () =>
      (await visit(app, "public/people")).json.people.map((item) => item.name);
    expect(await names()).toEqual([]);
    const back = await app.call("PATCH", "me/profile", { cookie, body: { status: "active" } });
    expect(back.status).toBe(200);
    expect(back.json.person.siteApproved).toBe(false);
    expect(await names()).toEqual([]);
    // Moving between shown statuses keeps it.
    const admin = await app.adminAccount();
    await app.call("PATCH", `people/${person.id}`, {
      cookie: admin.cookie,
      body: { siteApproved: true },
    });
    const away = await app.call("PATCH", "me/profile", { cookie, body: { status: "away" } });
    expect(away.json.person.siteApproved).toBe(true);
    expect(await names()).toEqual(["Al Alum"]);
  });

  it("sends a deleted card back to an admin, so a restore doesn't show it at once", async () => {
    const app = await createTestApp();
    const ada = await app.addPerson({ name: "Ada Example", status: "active", ...SHOWN });
    await app.store.softDelete("people", ada.id, { actor: "Admin" });
    const restored = await app.store.restore("people", ada.id, { actor: "Admin" });
    expect(restored.siteApprovedAt).toBe(null);
    expect((await visit(app, "public/people")).json.people).toEqual([]);
  });

  it("is the member's own choice: nobody else but an admin sets it, and only admins set the role", async () => {
    const app = await createTestApp();
    const { cookie } = await app.member();
    const other = await app.addPerson({ name: "Ot Her" });
    const own = await app.call("PATCH", "me/profile", {
      cookie,
      body: { siteRole: "President", siteRoleOrder: 1, siteApproved: true },
    });
    expect(own.status).toBe(400);
    expect(own.json.error.fields).toEqual({
      siteRole: "admin only",
      siteRoleOrder: "admin only",
      siteApproved: "admin only",
    });
    const created = await app.call("POST", "people", {
      cookie,
      body: { name: "New Example", status: "active", showOnSite: true, photoFocus: 10 },
    });
    expect(created.status).toBe(400);
    expect(created.json.error.fields).toEqual({
      showOnSite: "admin only",
      photoFocus: "admin only",
    });
    const theirs = await app.call("PATCH", `people/${other.id}`, {
      cookie,
      body: { showOnSite: true },
    });
    expect(theirs.status).toBe(403);
    const range = await app.call("PATCH", "me/profile", { cookie, body: { photoFocus: 101 } });
    expect(range.json.error.fields).toEqual({
      photoFocus: "must be a whole number from 0 to 100",
    });
  });
});

describe("a card's note and class order in the portal", () => {
  it("reach brothers only for cards on the site, the member's own card and admins", async () => {
    const { app, ada } = await portal();
    const note = { siteNote: "An internal remark", siteOrder: 3 };
    const off = await app.addPerson({ name: "Off Noted", ...note });
    const waiting = await app.addPerson({ name: "Wai Noted", showOnSite: true, ...note });
    const own = await app.member({ person: { name: "Own Noted", ...note } });
    const people = async (cookie) => {
      const result = await app.call("GET", "people", { cookie });
      expect(result.status).toBe(200);
      return new Map(result.json.items.map((person) => [person.id, person]));
    };

    for (const cookie of [await app.login(BROTHER_PASSWORD), own.cookie]) {
      const seen = await people(cookie);
      for (const id of [off.id, waiting.id]) {
        expect(seen.get(id)).not.toHaveProperty("siteNote");
        expect(seen.get(id)).not.toHaveProperty("siteOrder");
      }
      expect(seen.get(ada.id)).toMatchObject({ siteNote: "Director of Examples", siteOrder: 2 });
    }
    expect((await people(own.cookie)).get(own.person.id)).toMatchObject(note);
    const admin = await people(await app.login(ADMIN_PASSWORD));
    expect(admin.get(off.id)).toMatchObject(note);
  });
});
