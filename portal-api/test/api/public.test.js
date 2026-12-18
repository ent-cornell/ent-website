// GET /public/ventures and GET /public/ventures/:id/logo: the feed of the public Student Ventures
// page, which lists the live ventures with showOnSite as soon as their founders tick it, whether
// or not an admin has checked them since. All names here are made up.
import { describe, expect, it } from "vitest";
import { SESSION_COOKIE } from "../../lib/auth/session.js";
import { createTestApp } from "../helpers/app.js";

const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]);
const LOGO = "L".repeat(22);
const PUBLIC_CACHE = "public, max-age=60, s-maxage=300";
const NO_HEADER = { "X-ENT-Portal": null };

// What a visitor's browser sends: no session, no X-ENT-Portal.
const visit = (app, route, options = {}) =>
  app.call("GET", route, { ...options, headers: { ...NO_HEADER, ...options.headers } });

async function portal() {
  const app = await createTestApp();
  const ada = await app.addPerson({ name: "Ada Example", email: "ada@example.com" });
  const hal = await app.addPerson({ name: "Hal Hidden", hidden: true });
  const del = await app.addPerson({ name: "Dee Deleted" });
  await app.store.photos.put({ id: LOGO, contentType: "image/png", bytes: PNG });
  const shown = await app.addRecord("ventures", {
    name: "Shown Labs",
    tagline: "Tools for founders",
    description: "A longer description.",
    sectors: ["Fintech", "AI"],
    status: "active",
    stage: "revenue",
    foundedYear: 2025,
    location: "Ithaca, NY",
    founderIds: [hal.id, ada.id, del.id],
    otherFounders: "A friend from home",
    website: "https://example.com",
    instagram: "https://instagram.com/example",
    linkedin: "https://www.linkedin.com/company/example",
    deckUrl: "https://example.com/deck.pdf",
    programs: ["eLab"],
    awards: ["Best Pitch"],
    funding: "Pre-seed",
    hiring: true,
    lookingFor: "Designers",
    logo: `upload:${LOGO}`,
    showOnSite: true,
    siteApproved: true,
    sources: [{ kind: "linkedin", ref: "https://example.com/source", asOf: "2026-12-01" }],
  });
  await app.store.softDelete("people", del.id, { actor: "Admin" });
  const sitePath = await app.addRecord("ventures", {
    name: "another venture",
    logo: "/images/another.webp",
    showOnSite: true,
    siteApproved: true,
  });
  // Shown by its founders, and no admin has checked it yet: it shows all the same.
  const unchecked = await app.addRecord("ventures", {
    name: "Unchecked Co",
    logo: `upload:${LOGO}`,
    showOnSite: true,
  });
  const unlisted = await app.addRecord("ventures", {
    name: "Unlisted Co",
    logo: `upload:${LOGO}`,
  });
  const gone = await app.addRecord("ventures", {
    name: "Gone Co",
    logo: `upload:${LOGO}`,
    showOnSite: true,
    siteApproved: true,
  });
  await app.store.softDelete("ventures", gone.id, { actor: "Admin" });
  return { app, ada, hal, shown, sitePath, unchecked, unlisted, gone };
}

describe("GET /public/ventures", () => {
  it("lists the live ventures shown on the site, by name, with their public fields, checked or not", async () => {
    const { app, shown, sitePath, unchecked } = await portal();
    const result = await visit(app, "public/ventures");
    expect(result.status).toBe(200);
    expect(result.json).toEqual({
      ventures: [
        {
          id: sitePath.id,
          name: "another venture",
          tagline: null,
          description: null,
          sectors: [],
          status: null,
          foundedYear: null,
          location: null,
          website: null,
          instagram: null,
          linkedin: null,
          programs: [],
          awards: [],
          hiring: false,
          logoUrl: "/images/another.webp",
          founders: [],
          otherFounders: null,
        },
        {
          id: shown.id,
          name: "Shown Labs",
          tagline: "Tools for founders",
          description: "A longer description.",
          sectors: ["Fintech", "AI"],
          status: "active",
          foundedYear: 2025,
          location: "Ithaca, NY",
          website: "https://example.com",
          instagram: "https://instagram.com/example",
          linkedin: "https://www.linkedin.com/company/example",
          programs: ["eLab"],
          awards: ["Best Pitch"],
          hiring: true,
          logoUrl: `/api/portal/public/ventures/${shown.id}/logo`,
          founders: ["Ada Example"],
          otherFounders: "A friend from home",
        },
        {
          id: unchecked.id,
          name: "Unchecked Co",
          tagline: null,
          description: null,
          sectors: [],
          status: null,
          foundedYear: null,
          location: null,
          website: null,
          instagram: null,
          linkedin: null,
          programs: [],
          awards: [],
          hiring: false,
          logoUrl: `/api/portal/public/ventures/${unchecked.id}/logo`,
          founders: [],
          otherFounders: null,
        },
      ],
    });
  });

  it("never names a hidden or deleted founder, and carries no person ids or members-only fields", async () => {
    const { app } = await portal();
    const text = (await visit(app, "public/ventures")).bytes.toString("utf8");
    for (const hidden of [
      "Hal Hidden",
      "Dee Deleted",
      "p_",
      "deck.pdf",
      "Pre-seed",
      "Designers",
      "source",
      "revenue",
      "Seed",
      "ada@example.com",
      "version",
      "createdBy",
      "siteApproved",
    ]) {
      expect(text).not.toContain(hidden);
    }
  });

  it("names a hidden founder once an admin shows them again", async () => {
    const { app, hal, shown } = await portal();
    await app.store.update("people", hal.id, { hidden: false }, { actor: "Admin" });
    const result = await visit(app, "public/ventures");
    const venture = result.json.ventures.find((item) => item.id === shown.id);
    expect(venture.founders).toEqual(["Hal Hidden", "Ada Example"]);
  });

  it("answers everyone the same, cacheable by the CDN, without reading or clearing a session", async () => {
    const { app } = await portal();
    const visitor = await visit(app, "public/ventures");
    const stale = await visit(app, "public/ventures", {
      cookie: `${SESSION_COOKIE}=not-a-session`,
    });
    const { cookie } = await app.adminAccount();
    const admin = await app.call("GET", "public/ventures", { cookie });
    for (const result of [visitor, stale, admin]) {
      expect(result.status).toBe(200);
      expect(result.json).toEqual(visitor.json);
      expect(result.headers.get("cache-control")).toBe(PUBLIC_CACHE);
      expect(result.headers.get("x-content-type-options")).toBe("nosniff");
      expect(result.headers.get("referrer-policy")).toBe("same-origin");
      expect(result.headers.get("content-security-policy")).toBe(
        "default-src 'none'; frame-ancestors 'none'",
      );
      expect(result.headers.getSetCookie()).toEqual([]);
      expect(result.headers.get("access-control-allow-origin")).toBeNull();
    }
  });

  it("lists a venture as soon as a founder ticks showOnSite, and drops it when they untick it", async () => {
    const { app, unlisted } = await portal();
    const { cookie, person } = await app.member();
    const admin = await app.adminAccount();
    const names = async () =>
      (await visit(app, "public/ventures")).json.ventures.map((venture) => venture.name);
    const before = ["another venture", "Shown Labs", "Unchecked Co"];
    expect(await names()).toEqual(before);

    const shown = await app.call("PATCH", `ventures/${unlisted.id}`, {
      cookie,
      body: {
        showOnSite: true,
        founderIds: [person.id],
        sectors: ["consumer apps"],
        status: "acquired",
      },
    });
    expect(shown.status).toBe(200);
    expect(shown.json.item).toMatchObject({
      showOnSite: true,
      sectors: ["Consumer apps"],
      status: "acquired",
      siteApproved: false,
    });
    expect(await names()).toEqual([...before, "Unlisted Co"]);

    // An admin's check later changes nothing on the page.
    const checked = await app.call("PATCH", `ventures/${unlisted.id}`, {
      cookie: admin.cookie,
      body: { siteApproved: true },
    });
    expect(checked.json.item).toMatchObject({ siteApproved: true });
    expect(await names()).toEqual([...before, "Unlisted Co"]);

    await app.call("PATCH", `ventures/${unlisted.id}`, { cookie, body: { showOnSite: false } });
    expect(await names()).toEqual(before);
  });

  it("lists no logo for a stored site path outside the site's image folders", async () => {
    const app = await createTestApp();
    for (const logo of [
      "/api/portal/photos/AAAAAAAAAAAAAAAAAAAAAA",
      "/x/../api/portal/photos/AAAAAAAAAAAAAAAAAAAAAA",
      "//elsewhere.example/x.png",
      "/favicon.ico",
    ]) {
      const venture = await app.addRecord("ventures", {
        name: `Old ${logo.length}`,
        showOnSite: true,
        siteApproved: true,
      });
      await app.store.update("ventures", venture.id, { logo }, { actor: "Seed" });
      const listed = (await visit(app, "public/ventures")).json.ventures;
      expect([logo, listed.find((item) => item.id === venture.id).logoUrl]).toEqual([logo, null]);
      await app.store.softDelete("ventures", venture.id, { actor: "Seed" });
    }
  });

  it("answers an empty list when no venture is shown", async () => {
    const app = await createTestApp();
    await app.addRecord("ventures", { name: "Private Co" });
    const result = await visit(app, "public/ventures");
    expect(result.status).toBe(200);
    expect(result.json).toEqual({ ventures: [] });
  });

  it("only reads", async () => {
    const { app } = await portal();
    const result = await app.call("POST", "public/ventures", { body: {} });
    expect(result.status).toBe(405);
    expect(result.headers.get("allow")).toBe("GET, OPTIONS");
  });
});

describe("GET /public/ventures/:id/logo", () => {
  it("serves the uploaded logo of a venture the feed lists, checked by an admin or not", async () => {
    const { app, shown, unchecked } = await portal();
    for (const venture of [shown, unchecked]) {
      const result = await visit(app, `public/ventures/${venture.id}/logo`);
      expect(result.status).toBe(200);
      expect(result.bytes.equals(PNG)).toBe(true);
      expect(result.headers.get("content-type")).toBe("image/png");
      expect(result.headers.get("cache-control")).toBe(PUBLIC_CACHE);
      expect(result.headers.get("x-content-type-options")).toBe("nosniff");
      expect(result.headers.get("cross-origin-resource-policy")).toBe("same-origin");
      expect(result.headers.getSetCookie()).toEqual([]);
    }
  });

  it("is a 404 for a venture not shown, deleted, without an uploaded logo or unknown", async () => {
    const { app, unlisted, gone, sitePath } = await portal();
    const ids = [unlisted.id, gone.id, sitePath.id, "v_unknown000", "p_abcdefghij", "x"];
    for (const id of ids) {
      const result = await visit(app, `public/ventures/${id}/logo`);
      expect(result.status).toBe(404);
      expect(result.json.error.code).toBe("not_found");
    }
  });

  it("is a 404 while the logo is also any member's photo, listed, hidden or deleted", async () => {
    const { app, ada, hal, shown } = await portal();
    await app.store.update("people", hal.id, { photo: `upload:${LOGO}` });
    expect((await visit(app, `public/ventures/${shown.id}/logo`)).status).toBe(404);
    await app.store.update("people", hal.id, { photo: null });
    expect((await visit(app, `public/ventures/${shown.id}/logo`)).status).toBe(200);
    await app.store.update("people", ada.id, { photo: `upload:${LOGO}` });
    expect((await visit(app, `public/ventures/${shown.id}/logo`)).status).toBe(404);
    await app.store.softDelete("people", ada.id, { actor: "Admin" });
    expect((await visit(app, `public/ventures/${shown.id}/logo`)).status).toBe(404);
  });

  it("stops serving the logo once the venture leaves the site, and never because of a check", async () => {
    const { app, shown } = await portal();
    await app.store.update("ventures", shown.id, { siteApproved: false }, { actor: "Admin" });
    expect((await visit(app, `public/ventures/${shown.id}/logo`)).status).toBe(200);
    await app.store.update("ventures", shown.id, { showOnSite: false }, { actor: "Admin" });
    expect((await visit(app, `public/ventures/${shown.id}/logo`)).status).toBe(404);
  });
});

describe("old venture categories", () => {
  it("are refused on writes and translated on imports, stage to status too", async () => {
    const app = await createTestApp();
    const { cookie } = await app.adminAccount();
    const write = await app.call("POST", "ventures", {
      cookie,
      body: { name: "Example", category: "Fintech" },
    });
    expect(write.status).toBe(400);
    expect(write.json.error.fields).toEqual({ category: "unknown field" });

    const imported = await app.call("POST", "admin/import", {
      cookie,
      body: {
        collections: {
          ventures: [
            { id: "v_oldfile001", name: "Old File", category: "Climate & Energy" },
            { id: "v_oldfile002", name: "Older File", category: "Tech" },
            { id: "v_oldfile003", name: "Sold File", category: "AI", stage: "acquired" },
            { id: "v_oldfile004", name: "Shut File", category: null, stage: "closed" },
            { id: "v_oldfile005", name: "Live File", category: "AI", stage: "revenue" },
          ],
        },
      },
    });
    expect(imported.status).toBe(200);
    expect((await app.store.get("ventures", "v_oldfile001")).sectors).toEqual(["Climate"]);
    expect((await app.store.get("ventures", "v_oldfile002")).sectors).toEqual([]);
    // As migration 0006 does, an acquired or closed venture takes that status.
    const statuses = [];
    for (const id of ["v_oldfile003", "v_oldfile004", "v_oldfile005"]) {
      statuses.push((await app.store.get("ventures", id)).status ?? null);
    }
    expect(statuses).toEqual(["acquired", "closed", null]);
  });
});
