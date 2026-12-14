// Ventures end to end on Postgres: founders own them, and the database lets one live venture
// have a name key, even when two members save the same name at the same moment. All names and
// addresses here are made up.
import { describe, expect, it } from "vitest";
import { createPortal, created, e2eDatabase } from "./helpers.js";

const db = e2eDatabase();

// A member signed in through the roster, with their profile.
async function member(portal, admin, name) {
  const slug = name.toLowerCase().replace(/\W+/g, ".");
  const person = await created(portal, admin, "people", {
    name,
    status: "active",
    email: `${slug}@example.com`,
  });
  const email = `${slug}@example.com`;
  const signIn = await portal.signIn({ sub: `google-${slug}`, email, name, hd: "example.com" });
  expect(signIn.json.decision).toBe("roster");
  return { person, cookie: signIn.cookie };
}

describe("ventures on Postgres", () => {
  it("belong to their founders", async () => {
    const portal = await createPortal();
    const admin = await portal.admin();
    const fran = await member(portal, admin, "Fran Founder");
    const gus = await member(portal, admin, "Gus Member");
    const venture = await created(portal, fran.cookie, "ventures", {
      name: "Fran Labs",
      founderIds: [fran.person.id],
      showOnSite: true,
    });
    expect(venture.canEdit).toBe(true);
    const refused = await portal.call("PATCH", `ventures/${venture.id}`, {
      cookie: gus.cookie,
      body: { tagline: "Not mine" },
    });
    expect([refused.status, refused.json.error.message]).toEqual([
      403,
      "Only this venture's founders or an admin can change it.",
    ]);
    const read = await portal.call("GET", "bootstrap", { cookie: gus.cookie });
    expect(read.json.ventures.find((item) => item.id === venture.id).canEdit).toBe(false);
    const own = await portal.call("PATCH", `ventures/${venture.id}`, {
      cookie: fran.cookie,
      headers: { "If-Match": String(venture.version) },
      body: { tagline: "Mine" },
    });
    expect(own.status).toBe(200);
    // On show, but not on the public site until an admin approves it.
    const feed = async () =>
      (await portal.call("GET", "public/ventures", { headers: { "X-ENT-Portal": null } })).json
        .ventures;
    expect(await feed()).toEqual([]);
    const approved = await portal.call("PATCH", `ventures/${venture.id}`, {
      cookie: admin,
      body: { siteApproved: true },
    });
    expect(approved.json.item).toMatchObject({ siteApproved: true, version: 3 });
    expect(approved.json.item.siteApprovedAt).toBe(approved.json.item.updatedAt);
    expect((await feed()).map((item) => item.name)).toEqual(["Fran Labs"]);
    // Fran's founders change sends it back to an admin.
    const added = await portal.call("PATCH", `ventures/${venture.id}`, {
      cookie: fran.cookie,
      body: { founderIds: [fran.person.id, gus.person.id] },
    });
    expect(added.json.item).toMatchObject({ siteApproved: false, siteApprovedAt: null });
    expect(await feed()).toEqual([]);
  });

  it("let only one of two simultaneous saves of the same name win", async () => {
    const portal = await createPortal();
    const admin = await portal.admin();
    const fran = await member(portal, admin, "Fran Founder");
    const gus = await member(portal, admin, "Gus Member");
    for (let round = 0; round < 5; round += 1) {
      const results = await Promise.all([
        portal.call("POST", "ventures", { cookie: fran.cookie, body: { name: `Race ${round}` } }),
        portal.call("POST", "ventures", { cookie: gus.cookie, body: { name: `RACE-${round}!` } }),
      ]);
      expect(results.map((result) => result.status).sort()).toEqual([201, 409]);
      const lost = results.find((result) => result.status === 409);
      expect(lost.json.error).toEqual({
        code: "conflict",
        message: "A venture with that name is already listed.",
        fields: { name: "already listed" },
      });
    }
    const { rows } = await db.sql.query("select count(*)::int as count from ventures");
    expect(rows[0].count).toBe(5);
  });

  it("refuse a clash on rename, restore and import with the API's answers", async () => {
    const portal = await createPortal();
    const admin = await portal.admin();
    const first = await created(portal, admin, "ventures", { name: "Café Labs" });
    const second = await created(portal, admin, "ventures", { name: "Second Co" });
    const rename = await portal.call("PATCH", `ventures/${second.id}`, {
      cookie: admin,
      body: { name: "CAFE LABS" },
    });
    expect([rename.status, rename.json.error.fields]).toEqual([409, { name: "already listed" }]);

    await portal.call("DELETE", `ventures/${first.id}`, { cookie: admin });
    expect(
      (
        await portal.call("PATCH", `ventures/${second.id}`, {
          cookie: admin,
          body: { name: "cafe-labs" },
        })
      ).status,
    ).toBe(200);
    const restore = await portal.call("POST", `ventures/${first.id}/restore`, { cookie: admin });
    expect([restore.status, restore.json.error.fields]).toEqual([409, { name: "already listed" }]);

    const imported = await portal.call("POST", "admin/import", {
      cookie: admin,
      body: {
        collections: {
          ventures: [
            { id: "v_import0001", name: "New One" },
            { id: "v_import0002", name: "new-one" },
          ],
        },
      },
    });
    expect([imported.status, imported.json.error.fields]).toEqual([
      400,
      { "ventures.v_import0002.name": "already listed" },
    ]);
    const { rows } = await db.sql.query("select id from ventures where id like 'v_import%'");
    expect(rows).toEqual([]);
  });
});
