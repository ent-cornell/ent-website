import { describe, expect, it } from "vitest";
import { COLLECTIONS, ID_PREFIX } from "../../lib/schema.js";
import { createTestApp } from "../helpers/app.js";

describe("records", () => {
  it("are created with a server id of the collection's prefix and server-owned fields", async () => {
    const app = await createTestApp();
    const { cookie } = await app.member();
    const minimal = {
      people: { name: "New Brother", status: "new_member" },
      ventures: { name: "Acme" },
      contacts: { name: "Casey" },
      interactions: { date: "2026-12-01", type: "coffee_chat", title: "Coffee" },
      competitions: { name: "Pitch night" },
      resources: { title: "Deck template", category: "pitching" },
      classes: { name: "Omicron" },
    };
    expect(Object.keys(minimal).sort()).toEqual([...COLLECTIONS].sort());
    // Only admins name a pledge class (access.test.js), so an admin account adds that one.
    const admin = await app.adminAccount({ person: { name: "Test Brother" } });
    for (const collection of COLLECTIONS) {
      const as = collection === "classes" ? admin.cookie : cookie;
      const result = await app.call("POST", collection, { cookie: as, body: minimal[collection] });
      expect([collection, result.status]).toEqual([collection, 201]);
      expect(result.json.item.id).toMatch(new RegExp(`^${ID_PREFIX[collection]}_[a-z0-9]{10}$`));
      expect(result.json.item).toMatchObject({
        version: 1,
        createdBy: "Test Brother",
        deletedAt: null,
      });
    }
  });

  it("are listed as { items } and read as { item }", async () => {
    const app = await createTestApp();
    const { cookie } = await app.member();
    const venture = await app.addRecord("ventures", { name: "Acme" });
    const list = await app.call("GET", "ventures", { cookie });
    expect(list.json.items.map((item) => item.id)).toEqual([venture.id]);
    const one = await app.call("GET", `ventures/${venture.id}`, { cookie });
    expect(one.json.item.name).toBe("Acme");
  });

  it("answer 404 for unknown, malformed and other collections' ids", async () => {
    const app = await createTestApp();
    const { cookie } = await app.member();
    const venture = await app.addRecord("ventures", { name: "Acme" });
    for (const route of [
      "ventures/v_zzzzzzzzzz",
      "ventures/not-an-id",
      `people/${venture.id}`,
      "ventures/V_ABCDEFGHIJ",
    ]) {
      const result = await app.call("GET", route, { cookie });
      expect([route, result.status]).toEqual([route, 404]);
      expect(result.json.error.code).toBe("not_found");
    }
  });

  it("are patched with only the given fields", async () => {
    const app = await createTestApp();
    const { cookie } = await app.member();
    const venture = await app.addRecord("ventures", { name: "Acme", tagline: "Old" });
    const result = await app.call("PATCH", `ventures/${venture.id}`, {
      cookie,
      body: { stage: "idea", tagline: "" },
    });
    expect(result.json.item).toMatchObject({
      name: "Acme",
      tagline: null,
      stage: "idea",
      version: 2,
    });
  });

  it("refuse a stale If-Match with 409 version_conflict", async () => {
    const app = await createTestApp();
    const { cookie } = await app.member();
    const venture = await app.addRecord("ventures", { name: "Acme" });
    const fresh = await app.call("PATCH", `ventures/${venture.id}`, {
      cookie,
      headers: { "If-Match": '"1"' },
      body: { tagline: "First" },
    });
    expect(fresh.status).toBe(200);
    const stale = await app.call("PATCH", `ventures/${venture.id}`, {
      cookie,
      headers: { "If-Match": "1" },
      body: { tagline: "Second" },
    });
    expect(stale.status).toBe(409);
    expect(stale.json.error.code).toBe("version_conflict");
    const garbage = await app.call("PATCH", `ventures/${venture.id}`, {
      cookie,
      headers: { "If-Match": "abc" },
      body: { tagline: "Third" },
    });
    expect(garbage.status).toBe(400);
    const any = await app.call("PATCH", `ventures/${venture.id}`, {
      cookie,
      headers: { "If-Match": "*" },
      body: { tagline: "Fourth" },
    });
    expect(any.json.item.tagline).toBe("Fourth");
  });

  it("are soft-deleted and restored by admins", async () => {
    const app = await createTestApp();
    const { cookie } = await app.adminAccount();
    const venture = await app.addRecord("ventures", { name: "Acme" });
    expect((await app.call("DELETE", `ventures/${venture.id}`, { cookie })).json).toEqual({
      ok: true,
    });
    expect((await app.call("GET", `ventures/${venture.id}`, { cookie })).status).toBe(404);
    expect((await app.call("GET", "ventures", { cookie })).json.items).toEqual([]);
    expect((await app.call("DELETE", `ventures/${venture.id}`, { cookie })).status).toBe(404);
    const restored = await app.call("POST", `ventures/${venture.id}/restore`, { cookie });
    expect(restored.json.item).toMatchObject({ id: venture.id, deletedAt: null });
    const actions = (await app.store.audit.list()).map((entry) => entry.action);
    expect(actions).toEqual(["record.restore", "record.delete"]);
  });

  it("map store errors: unknown refs, lineage loops and taken emails", async () => {
    const app = await createTestApp();
    const { person, cookie } = await app.member({ person: { email: "taken@example.com" } });
    const other = await app.addPerson({ bigId: person.id });

    const ghost = await app.call("POST", "ventures", {
      cookie,
      body: { name: "Acme", founderIds: ["p_zzzzzzzzzz"] },
    });
    expect(ghost.status).toBe(400);
    expect(ghost.json.error.fields).toEqual({ founderIds: "unknown or deleted record" });

    const loop = await app.call("PATCH", `people/${person.id}`, {
      cookie,
      body: { bigId: other.id },
    });
    expect(loop.status).toBe(400);
    expect(loop.json.error.fields).toEqual({ bigId: "would make a loop" });

    await app.addPerson({ email: "other@example.com" });
    const taken = await app.call("PATCH", `people/${person.id}`, {
      cookie,
      body: { email: "OTHER@example.com" },
    });
    expect(taken.status).toBe(409);
    expect(taken.json.error).toMatchObject({ code: "conflict", fields: { email: "already used" } });
  });

  it("let only admins set the email or NetID of a profile that isn't theirs", async () => {
    const app = await createTestApp();
    const { person, cookie } = await app.member({ person: { email: "mine@example.com" } });
    // Whoever signs in with a roster email or NetID gets that profile and an active account.
    const planted = await app.call("POST", "people", {
      cookie,
      body: { name: "Second Me", status: "active", email: "alt@gmail.com", netid: "zz999" },
    });
    expect(planted.status).toBe(400);
    expect(planted.json.error.fields).toEqual({ email: "admin only", netid: "admin only" });
    expect(await app.store.list("people")).toHaveLength(1);

    const own = await app.call("PATCH", `people/${person.id}`, {
      cookie,
      body: { email: "new@example.com", netid: "pb123" },
    });
    expect(own.status).toBe(200);
    expect(own.json.item).toMatchObject({ email: "new@example.com", netid: "pb123" });

    const admin = await app.adminAccount();
    const added = await app.call("POST", "people", {
      cookie: admin.cookie,
      body: { name: "Roster Add", status: "active", email: "roster@example.com" },
    });
    expect(added.status).toBe(201);
  });

  it("audit field names, never values", async () => {
    const app = await createTestApp();
    const { person, cookie } = await app.member();
    await app.call("PATCH", `people/${person.id}`, {
      cookie,
      body: { email: "secret.value@example.com", headline: "Hi" },
    });
    const [entry] = await app.store.audit.list({ limit: 1 });
    expect(entry).toMatchObject({
      action: "record.update",
      collection: "people",
      recordId: person.id,
      actor: "Test Brother",
      details: { changed: ["email", "headline"] },
    });
    expect(JSON.stringify(entry)).not.toContain("secret.value");
  });
});

describe("GET /bootstrap", () => {
  it("returns everything the portal needs in one response", async () => {
    const app = await createTestApp();
    const { cookie, person, account } = await app.member({ person: { pledgeClass: "Xi" } });
    await app.addRecord("classes", { name: "Xi" });
    await app.store.settings.set({ announcement: "Formal is Friday" });
    const { json } = await app.call("GET", "bootstrap", { cookie });
    expect(Object.keys(json).sort()).toEqual(
      [
        "kind",
        "role",
        "status",
        "account",
        "person",
        ...COLLECTIONS,
        "lineage",
        "announcement",
        "suggestedNextClass",
        "serverTime",
        "features",
      ].sort(),
    );
    expect(json).toMatchObject({
      kind: "account",
      role: "member",
      status: "active",
      account: { id: account.id },
      person: { id: person.id },
      announcement: "Formal is Friday",
      suggestedNextClass: "Omicron",
      serverTime: app.now().toISOString(),
      features: { google: true },
    });
    expect(json.lineage.nodes.map((node) => node.id)).toEqual([person.id]);
  });
});
