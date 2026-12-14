// Records, end to end on Postgres: the database's own checks reach the API as field errors
// (a lineage loop, a stale version), photos go in and come back as bytes, the public ventures
// feed shows only what members chose to show, matches are scored on stored profiles, and an
// export imports back unchanged. All names here are made up.
import { describe, expect, it } from "vitest";
import { createPortal, created, e2eDatabase } from "./helpers.js";

const db = e2eDatabase();

const PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=",
  "base64",
);

describe("the lineage", () => {
  it("refuses a loop with a field error, deleted people included", async () => {
    const portal = await createPortal();
    const admin = await portal.admin();
    const big = await created(portal, admin, "people", { name: "Big", status: "alumni" });
    const little = await created(portal, admin, "people", {
      name: "Little",
      status: "active",
      bigId: big.id,
    });
    const grand = await created(portal, admin, "people", {
      name: "Grand Little",
      status: "new_member",
      bigId: little.id,
    });

    const loop = await portal.call("PATCH", `people/${big.id}`, {
      cookie: admin,
      body: { bigId: grand.id },
    });
    expect(loop.status).toBe(400);
    expect(loop.json.error).toMatchObject({
      code: "invalid",
      fields: { bigId: "would make a loop" },
    });
    const self = await portal.call("PATCH", `people/${big.id}`, {
      cookie: admin,
      body: { bigId: big.id },
    });
    expect(self.json.error.fields).toEqual({ bigId: "would make a loop" });

    expect((await portal.call("DELETE", `people/${little.id}`, { cookie: admin })).status).toBe(
      200,
    );
    const throughDeleted = await portal.call("PATCH", `people/${big.id}`, {
      cookie: admin,
      body: { bigId: grand.id },
    });
    expect(throughDeleted.json.error.fields).toEqual({ bigId: "would make a loop" });
    const ghost = await portal.call("PATCH", `people/${grand.id}`, {
      cookie: admin,
      body: { family: "Atlas" },
    });
    expect(ghost.status).toBe(200);

    const map = await portal.call("GET", "lineage", { cookie: admin });
    expect(map.json.nodes.map((node) => [node.id, node.bigId, node.depth])).toEqual(
      expect.arrayContaining([
        [big.id, null, 0],
        [grand.id, null, 0],
      ]),
    );
    expect(map.json.nodes.map((node) => node.id)).not.toContain(little.id);
    expect(await db.store.get("people", big.id)).toMatchObject({ bigId: null, version: 1 });
  });
});

describe("versions", () => {
  it("turn a stale If-Match into 409 and leave the record as it was", async () => {
    const portal = await createPortal();
    const admin = await portal.admin();
    const venture = await created(portal, admin, "ventures", { name: "Example Ventures" });
    const first = await portal.call("PATCH", `ventures/${venture.id}`, {
      cookie: admin,
      headers: { "If-Match": String(venture.version) },
      body: { tagline: "First edit" },
    });
    expect(first.json.item).toMatchObject({ tagline: "First edit", version: 2 });
    const stale = await portal.call("PATCH", `ventures/${venture.id}`, {
      cookie: admin,
      headers: { "If-Match": String(venture.version) },
      body: { tagline: "Stale edit" },
    });
    expect(stale.status).toBe(409);
    expect(stale.json.error.code).toBe("version_conflict");
    expect(await db.store.get("ventures", venture.id)).toMatchObject({
      tagline: "First edit",
      version: 2,
    });
  });

  it("report taken emails and missing links as field errors", async () => {
    const portal = await createPortal();
    const admin = await portal.admin();
    await created(portal, admin, "people", {
      name: "First",
      status: "active",
      email: "same@example.com",
    });
    const twin = await portal.call("POST", "people", {
      cookie: admin,
      body: { name: "Second", status: "active", email: "Same@Example.com" },
    });
    expect(twin.status).toBe(409);
    expect(twin.json.error).toMatchObject({ code: "conflict", fields: { email: "already used" } });
    const missing = await portal.call("POST", "ventures", {
      cookie: admin,
      body: { name: "Orphan", founderIds: ["p_zzzzzzzzzz"] },
    });
    expect(missing.status).toBe(400);
    expect(missing.json.error.fields).toEqual({ founderIds: "unknown or deleted record" });
  });
});

describe("photos", () => {
  it("are stored by type sniffed from the bytes and served back to signed-in readers", async () => {
    const portal = await createPortal();
    const admin = await portal.admin();
    const upload = await portal.call("POST", "photos", {
      cookie: admin,
      raw: PNG,
      headers: { "Content-Type": "image/jpeg" },
    });
    expect(upload.status).toBe(201);
    const photo = upload.json.photo;
    expect(photo).toMatch(/^upload:[A-Za-z0-9_-]{22}$/);
    const person = await created(portal, admin, "people", {
      name: "Pictured",
      status: "active",
      photo,
    });
    expect(person.photo).toBe(photo);

    const path = `photos/${photo.slice("upload:".length)}`;
    const anonymous = await portal.call("GET", path, { headers: { "X-ENT-Portal": null } });
    expect(anonymous.status).toBe(401);
    const fetched = await portal.call("GET", path, {
      cookie: admin,
      headers: { "X-ENT-Portal": null },
    });
    expect(fetched.status).toBe(200);
    expect(fetched.headers.get("content-type")).toBe("image/png");
    expect(fetched.headers.get("cache-control")).toBe("private, max-age=86400");
    expect(fetched.bytes.equals(PNG)).toBe(true);

    const notImage = await portal.call("POST", "photos", {
      cookie: admin,
      raw: Buffer.from("<svg onload=alert(1)>"),
      headers: { "Content-Type": "image/png" },
    });
    expect(notImage.status).toBe(415);
    const { rows } = await db.sql.query("select content_type, size from photos");
    expect(rows).toEqual([{ content_type: "image/png", size: PNG.length }]);
  });
});

describe("the public ventures feed", () => {
  it("lists shown ventures and their logos to anyone, without hidden founders", async () => {
    const portal = await createPortal();
    const admin = await portal.admin();
    const upload = await portal.call("POST", "photos", { cookie: admin, raw: PNG });
    const shownFounder = await created(portal, admin, "people", {
      name: "Sky Shown",
      status: "active",
    });
    const hiddenFounder = await created(portal, admin, "people", {
      name: "Hana Hidden",
      status: "alumni",
      hidden: true,
    });
    const venture = await created(portal, admin, "ventures", {
      name: "Open Labs",
      sectors: ["Climate", "Deeptech"],
      status: "active",
      founderIds: [hiddenFounder.id, shownFounder.id],
      funding: "Seed round",
      logo: upload.json.photo,
      showOnSite: true,
      siteApproved: true,
    });
    await created(portal, admin, "ventures", { name: "Quiet Co", logo: upload.json.photo });

    const anonymous = { headers: { "X-ENT-Portal": null } };
    const feed = await portal.call("GET", "public/ventures", anonymous);
    expect(feed.status).toBe(200);
    expect(feed.headers.get("cache-control")).toBe("public, max-age=60, s-maxage=300");
    expect(feed.json.ventures).toEqual([
      expect.objectContaining({
        id: venture.id,
        name: "Open Labs",
        sectors: ["Climate", "Deeptech"],
        status: "active",
        founders: ["Sky Shown"],
        logoUrl: `/api/portal/public/ventures/${venture.id}/logo`,
      }),
    ]);
    expect(feed.json.ventures[0]).not.toHaveProperty("funding");

    const logo = await portal.call("GET", `public/ventures/${venture.id}/logo`, anonymous);
    expect(logo.status).toBe(200);
    expect(logo.bytes.equals(PNG)).toBe(true);
    await portal.call("PATCH", `ventures/${venture.id}`, {
      cookie: admin,
      body: { showOnSite: false },
    });
    expect((await portal.call("GET", `public/ventures/${venture.id}/logo`, anonymous)).status).toBe(
      404,
    );
    expect((await portal.call("GET", "public/ventures", anonymous)).json).toEqual({
      ventures: [],
    });
  });
});

describe("matches", () => {
  it("are scored on stored profiles with a reason for every point", async () => {
    const portal = await createPortal();
    const admin = await portal.admin();
    const me = await created(portal, admin, "people", {
      name: "Seeker",
      status: "active",
      email: "seeker@example.com",
      industries: ["Fintech"],
      interests: ["Climbing"],
      lookingFor: "a mentor in fintech",
    });
    const mentor = await created(portal, admin, "people", {
      name: "Mentor",
      status: "alumni",
      industries: ["Fintech"],
      interests: ["climbing"],
      openTo: ["mentoring"],
    });
    await created(portal, admin, "people", { name: "Stranger", status: "active" });
    await created(portal, admin, "people", {
      name: "Hidden Fintech",
      status: "alumni",
      industries: ["Fintech"],
      hidden: true,
    });
    await created(portal, admin, "contacts", {
      name: "Investor",
      category: "investor",
      tags: ["Fintech"],
    });
    await created(portal, admin, "contacts", {
      name: "Do Not Contact",
      tags: ["Fintech"],
      doNotContact: true,
    });
    const { cookie } = await portal.signIn({
      sub: "g-seeker",
      email: "seeker@example.com",
      hd: "example.com",
    });

    const result = await portal.call("GET", "match?limit=5", { cookie });
    expect(result.status).toBe(200);
    expect(result.json.person.id).toBe(me.id);
    expect(result.json.people.map((entry) => entry.personId)).toEqual([mentor.id]);
    const [top] = result.json.people;
    expect(top.reasons).toEqual(
      expect.arrayContaining(["Both in Fintech", "Both interested in Climbing"]),
    );
    expect(top.score).toBeGreaterThanOrEqual(6);
    expect(result.json.contacts).toHaveLength(1);
    expect(result.json.contacts[0].reasons).toContain("Tagged Fintech");
    expect(JSON.stringify(result.json)).not.toContain("Hidden Fintech");
  });
});

describe("export and import", () => {
  it("round-trip every collection through the API, into the same database and an empty one", async () => {
    const portal = await createPortal();
    const admin = await portal.admin();
    const big = await created(portal, admin, "people", {
      name: "Big",
      status: "alumni",
      email: "big@example.com",
      experience: [{ title: "Founder", org: "Example Co" }],
    });
    const little = await created(portal, admin, "people", {
      name: "Little",
      status: "active",
      bigId: big.id,
    });
    const contact = await created(portal, admin, "contacts", { name: "Grace Sample" });
    const venture = await created(portal, admin, "ventures", {
      name: "Example Ventures",
      founderIds: [little.id, big.id],
    });
    await created(portal, admin, "interactions", {
      date: "2026-11-02",
      type: "speaker",
      title: "Founder talk",
      contactIds: [contact.id],
      personIds: [big.id],
    });
    await created(portal, admin, "competitions", {
      name: "Fall Pitch Night",
      judgeIds: [contact.id],
      placements: [{ place: "1st", ventureId: venture.id, personIds: [little.id] }],
    });
    await created(portal, admin, "resources", { title: "Deck template", category: "templates" });
    await created(portal, admin, "classes", { name: "Xi" });
    const gone = await created(portal, admin, "ventures", { name: "Gone Ventures" });
    await portal.call("DELETE", `ventures/${gone.id}`, { cookie: admin });
    // A member's own profile (reviewed: the member wrote it) and a venture the member added.
    const invite = await portal.call("POST", "admin/invites", {
      cookie: admin,
      body: { label: "Xi class", pledgeClass: "Xi" },
    });
    const member = await portal.signIn(
      { sub: "g-round-trip", email: "round.trip@example.com", name: "Round Trip" },
      invite.json.token,
    );
    const profile = await portal.call("POST", "me/profile", {
      cookie: member.cookie,
      body: { name: "Round Trip" },
    });
    expect(profile.json.person.reviewedAt).not.toBeNull();
    const own = await created(portal, member.cookie, "ventures", { name: "Member Ventures" });
    expect(own.createdBy).toBe("Round Trip");

    const exported = await portal.call("GET", "admin/export", { cookie: admin });
    expect(exported.status).toBe(200);
    const { collections } = exported.json;
    expect(collections.ventures.map((item) => item.id).sort()).toEqual(
      [venture.id, gone.id, own.id].sort(),
    );
    expect(JSON.stringify(exported.json)).not.toMatch(/scrypt|googleSub|tokenHash/);

    // The live records, without what an import rewrites by design (the last edit, who made it
    // and the version) or what follows the accounts, which an import never touches (claimed).
    const rewritten = new Set([
      "updatedAt",
      "updatedBy",
      "updatedByPersonId",
      "version",
      "claimed",
    ]);
    const comparable = (all) =>
      Object.fromEntries(
        Object.entries(all).map(([collection, items]) => [
          collection,
          items
            .filter((item) => !item.deletedAt)
            .map((item) =>
              Object.fromEntries(Object.entries(item).filter(([key]) => !rewritten.has(key))),
            )
            .sort((a, b) => (a.id < b.id ? -1 : 1)),
        ]),
      );

    const same = await portal.call("POST", "admin/import", {
      cookie: admin,
      body: { collections },
    });
    expect(same.status).toBe(200);
    expect(same.json.imported.people).toEqual({ inserted: 0, updated: 3 });
    expect(same.json.skipped).toEqual({ ventures: 1 });
    const afterSame = (await db.store.exportAll()).collections;
    expect(comparable(afterSame)).toEqual(comparable(collections));

    const tables = await db.sql.query(
      "select tablename from pg_tables where schemaname = 'public' and tablename not in ('schema_migrations', 'settings', 'rate_limits')",
    );
    await db.sql.query(
      `truncate ${tables.rows.map((row) => `"${row.tablename}"`).join(", ")} cascade`,
    );
    const fresh = await portal.call("POST", "admin/import", {
      cookie: admin,
      body: { collections },
    });
    expect(fresh.status).toBe(200);
    expect(fresh.json.imported).toMatchObject({
      people: { inserted: 3, updated: 0 },
      ventures: { inserted: 2, updated: 0 },
      classes: { inserted: 1, updated: 0 },
    });
    const restored = (await db.store.exportAll()).collections;
    expect(comparable(restored)).toEqual(comparable(collections));
    // Who created what (name and person), when, and the member's review come back, so lists
    // keep their order and a hidden author stays unnamed.
    expect(await db.store.get("ventures", own.id)).toMatchObject({
      createdBy: "Round Trip",
      createdByPersonId: profile.json.person.id,
      createdAt: own.createdAt,
    });
    expect(await db.store.get("people", profile.json.person.id)).toMatchObject({
      reviewedAt: profile.json.person.reviewedAt,
    });
    const order = (all) =>
      Object.fromEntries(
        Object.entries(all).map(([collection, items]) => [
          collection,
          items.filter((item) => !item.deletedAt).map((item) => item.id),
        ]),
      );
    expect(order(restored)).toEqual(order(collections));
    const listed = await portal.call("GET", "people", { cookie: admin });
    expect(listed.json.items.map((item) => item.id)).toEqual([
      big.id,
      little.id,
      profile.json.person.id,
    ]);
    expect(await db.store.get("ventures", gone.id, { includeDeleted: true })).toBeNull();
    const lineage = await portal.call("GET", "lineage", { cookie: admin });
    expect(lineage.json.nodes.find((node) => node.id === little.id)).toMatchObject({
      bigId: big.id,
      depth: 1,
    });
  });
});
