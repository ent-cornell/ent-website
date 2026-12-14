// Hidden members, end to end on Postgres: once an admin hides a member, everyone but admins
// and that member reads the portal as if they were not there. No link, author name or family
// name leads to them, links to them are refused as unknown, and an edit keeps the links the
// editor can't see. An export and import keeps who wrote what. All names here are made up.
import { describe, expect, it } from "vitest";
import { BROTHER_PASSWORD } from "../helpers/app.js";
import { createPortal, created, e2eDatabase } from "./helpers.js";

const db = e2eDatabase();

// Two members join with an invite; Sam adds a venture, then an admin hides Sam and lists Pia
// as Sam's little.
async function hiddenMember() {
  const portal = await createPortal();
  const admin = await portal.admin();
  const invite = await portal.call("POST", "admin/invites", {
    cookie: admin,
    body: { label: "Xi class", pledgeClass: "Xi", maxUses: 2 },
  });
  const join = async (sub, name, extra = {}) => {
    const email = `${sub}@example.com`;
    const { cookie } = await portal.signIn({ sub, email, name }, invite.json.token);
    const profile = await portal.call("POST", "me/profile", { cookie, body: { name, ...extra } });
    return { cookie, id: profile.json.person.id };
  };
  const sam = await join("sam-secret", "Sam Secret", { family: "Phoenix" });
  const vera = await join("vera-viewer", "Vera Viewer");
  const venture = await created(portal, sam.cookie, "ventures", {
    name: "Example Labs",
    founderIds: [sam.id, vera.id],
  });
  const hide = await portal.call("PATCH", `people/${sam.id}`, {
    cookie: admin,
    body: { hidden: true },
  });
  expect(hide.status).toBe(200);
  const pia = await created(portal, admin, "people", {
    name: "Pia Peer",
    status: "active",
    bigId: sam.id,
  });
  return { portal, admin, sam, vera, venture, pia };
}

describe("a hidden member", () => {
  it("is out of what other members and the brother password read, links and names alike", async () => {
    const { portal, admin, sam, vera, venture, pia } = await hiddenMember();
    const brother = await portal.login(BROTHER_PASSWORD);
    for (const cookie of [vera.cookie, brother]) {
      const routes = ["bootstrap", "lineage", "people", `ventures/${venture.id}`];
      for (const route of [...routes, `match?personId=${pia.id}`]) {
        const { status, json } = await portal.call("GET", route, { cookie });
        const text = JSON.stringify(json);
        expect([route, status, text.includes(sam.id), text.includes("Sam Secret")]).toEqual([
          route,
          200,
          false,
          false,
        ]);
      }
      const read = await portal.call("GET", `ventures/${venture.id}`, { cookie });
      expect(read.json.item).toMatchObject({
        founderIds: [vera.id],
        createdBy: "A member",
        updatedBy: "A member",
      });
      expect(read.json.item).not.toHaveProperty("createdByPersonId");
      const lineage = await portal.call("GET", "lineage", { cookie });
      const node = lineage.json.nodes.find((entry) => entry.id === pia.id);
      expect(node).toMatchObject({ bigId: null, family: null });
    }

    // Sam and the admins still see it all.
    const own = await portal.call("GET", `ventures/${venture.id}`, { cookie: sam.cookie });
    expect(own.json.item).toMatchObject({ founderIds: [sam.id, vera.id], createdBy: "Sam Secret" });
    const full = await portal.call("GET", `ventures/${venture.id}`, { cookie: admin });
    expect(full.json.item).toMatchObject({ createdBy: "Sam Secret", createdByPersonId: sam.id });
    const tree = await portal.call("GET", "lineage", { cookie: admin });
    expect(tree.json.nodes.find((entry) => entry.id === pia.id)).toMatchObject({
      bigId: sam.id,
      family: "Phoenix",
    });
  });

  it("can't be linked by another member, nor unlinked by their edits", async () => {
    const { portal, sam, vera, venture } = await hiddenMember();
    const link = (id) =>
      portal.call("PATCH", `ventures/${venture.id}`, {
        cookie: vera.cookie,
        body: { founderIds: [vera.id, id] },
      });
    const unknown = await link("p_zzzzzzzzzz");
    expect(unknown.status).toBe(400);
    const hidden = await link(sam.id);
    expect([hidden.status, hidden.json]).toEqual([400, unknown.json]);

    const emptied = await portal.call("PATCH", `ventures/${venture.id}`, {
      cookie: vera.cookie,
      body: { founderIds: [] },
    });
    expect(emptied.json.item.founderIds).toEqual([]);
    expect(await db.store.get("ventures", venture.id)).toMatchObject({
      founderIds: [sam.id],
      updatedBy: "Vera Viewer",
      updatedByPersonId: vera.id,
    });
  });

  it("stays unnamed on what they wrote after an export and a fresh import", async () => {
    const { portal, admin, sam, vera, venture } = await hiddenMember();
    const exported = await portal.call("GET", "admin/export", { cookie: admin });
    const tables = await db.sql.query(
      "select tablename from pg_tables where schemaname = 'public' and tablename not in ('schema_migrations', 'settings', 'rate_limits')",
    );
    await db.sql.query(
      `truncate ${tables.rows.map((row) => `"${row.tablename}"`).join(", ")} cascade`,
    );
    const restored = await portal.call("POST", "admin/import", {
      cookie: admin,
      body: { collections: exported.json.collections },
    });
    expect(restored.status).toBe(200);
    expect(await db.store.get("ventures", venture.id)).toMatchObject({
      createdBy: "Sam Secret",
      createdByPersonId: sam.id,
    });
    // The accounts are gone with the truncate, so read as the brother password.
    const brother = await portal.login(BROTHER_PASSWORD);
    const read = await portal.call("GET", `ventures/${venture.id}`, { cookie: brother });
    expect(read.json.item).toMatchObject({ founderIds: [vera.id], createdBy: "A member" });
    expect(JSON.stringify(read.json)).not.toContain("Sam Secret");
  });
});
