// Signing in, end to end on Postgres: the brother password reads but never writes, failed
// logins run into the rate limit, a password change signs everyone out, and the Vercel function
// and the dev server both reach the database. All names and addresses here are made up.
import { describe, expect, it, vi } from "vitest";
import * as router from "../../api/router.js";
import { createPortalHandler } from "../../lib/handler.js";
import { createDevServer } from "../../server.js";
import { ADMIN_PASSWORD, BROTHER_PASSWORD } from "../helpers/app.js";
import { createPortal, created, e2eDatabase } from "./helpers.js";

const db = e2eDatabase();

describe("the brother password", () => {
  it("reads the directory without members-only fields or hidden people, and writes nothing", async () => {
    const portal = await createPortal();
    const admin = await portal.admin();
    const ada = await created(portal, admin, "people", {
      name: "Ada Example",
      status: "active",
      email: "ada@example.com",
      netid: "ae123",
      headline: "Builds tools for founders",
    });
    await created(portal, admin, "people", {
      name: "Hidden Example",
      status: "alumni",
      hidden: true,
    });
    await created(portal, admin, "contacts", {
      name: "Grace Sample",
      email: "grace@example.org",
      notes: "Met at the fall trek.",
    });

    const cookie = await portal.login(BROTHER_PASSWORD);
    const boot = await portal.call("GET", "bootstrap", { cookie });
    expect(boot.status).toBe(200);
    expect(boot.json).toMatchObject({ kind: "password", role: "reader", status: "active" });
    expect(boot.json.people).toEqual([
      expect.objectContaining({ id: ada.id, headline: "Builds tools for founders" }),
    ]);
    expect(boot.json.people[0]).not.toHaveProperty("email");
    expect(boot.json.people[0]).not.toHaveProperty("netid");
    expect(boot.json.contacts[0]).not.toHaveProperty("notes");
    const text = JSON.stringify(boot.json);
    for (const secret of ["ada@example.com", "ae123", "Hidden Example", "fall trek"]) {
      expect(text).not.toContain(secret);
    }

    const write = await portal.call("POST", "ventures", { cookie, body: { name: "Acme" } });
    expect(write.status).toBe(403);
    expect(write.json.error.code).toBe("sign_in_required");
    const edit = await portal.call("PATCH", `people/${ada.id}`, {
      cookie,
      body: { headline: "Changed" },
    });
    expect(edit.status).toBe(403);
    expect(await db.store.list("ventures")).toEqual([]);
    expect(await db.store.get("people", ada.id)).toMatchObject({
      headline: "Builds tools for founders",
      version: 1,
    });
  });
});

describe("password logins", () => {
  const from = (ip, password) => ({ headers: { "X-Real-IP": ip }, body: { password } });

  it("answer 429 after 10 failures from one address, while correct passwords don't count", async () => {
    const portal = await createPortal();
    for (let round = 0; round < 3; round += 1) {
      const ok = await portal.call("POST", "auth/login", from("203.0.113.7", BROTHER_PASSWORD));
      expect(ok.status).toBe(200);
    }
    for (let attempt = 0; attempt < 10; attempt += 1) {
      const wrong = await portal.call("POST", "auth/login", from("203.0.113.7", "not it at all"));
      expect(wrong.status).toBe(401);
      expect(wrong.json.error.code).toBe("bad_password");
    }
    const blocked = await portal.call("POST", "auth/login", from("203.0.113.7", BROTHER_PASSWORD));
    expect(blocked.status).toBe(429);
    expect(blocked.json.error.code).toBe("rate_limited");
    expect(Number(blocked.headers.get("retry-after"))).toBeGreaterThan(800);
    expect(blocked.cookie).toBeNull();

    const elsewhere = await portal.call("POST", "auth/login", from("198.51.100.4", ADMIN_PASSWORD));
    expect(elsewhere.status).toBe(200);
    // Only keyed hashes of the addresses reach the database.
    const { rows } = await db.sql.query("select key, count from rate_limits order by key");
    expect(JSON.stringify(rows)).not.toMatch(/203\.0\.113\.7|198\.51\.100\.4/);
    expect(rows.find((row) => row.key === "login:global")).toMatchObject({ count: 10 });
  });
});

describe("changing a password", () => {
  it("signs everyone out, keeps the admin who changed it signed in, and replaces the old one", async () => {
    const portal = await createPortal();
    const brother = await portal.login(BROTHER_PASSWORD);
    const admin = await portal.admin();
    expect((await portal.call("GET", "bootstrap", { cookie: brother })).status).toBe(200);

    const changed = await portal.call("POST", "admin/password", {
      cookie: admin,
      body: { kind: "brother", password: "a whole new brother password" },
    });
    expect(changed.status).toBe(200);
    expect(changed.cookie).not.toBeNull();
    expect((await db.store.settings.get()).sessionEpoch).toBe(1);

    const old = await portal.call("GET", "bootstrap", { cookie: brother });
    expect(old.status).toBe(401);
    expect((await portal.call("GET", "admin/audit", { cookie: admin })).status).toBe(401);
    expect((await portal.call("GET", "admin/audit", { cookie: changed.cookie })).status).toBe(200);

    expect(
      (await portal.call("POST", "auth/login", { body: { password: BROTHER_PASSWORD } })).status,
    ).toBe(401);
    const fresh = await portal.login("a whole new brother password");
    expect((await portal.call("GET", "bootstrap", { cookie: fresh })).status).toBe(200);
    const [entry] = (await db.store.audit.list()).filter(
      (item) => item.action === "admin.password",
    );
    expect(entry).toMatchObject({ actor: "Admin", details: { kind: "brother" } });
    expect(JSON.stringify(await db.store.audit.list())).not.toContain("a whole new");
  });
});

describe("the entry points", () => {
  it("api/router.js answers /health from the environment's database", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    try {
      const response = await router.GET(
        new Request("https://www.entcornell.com/api/router?__route=health"),
      );
      expect(response.status).toBe(200);
      expect(await response.json()).toEqual({ ok: true, db: true });
    } finally {
      vi.restoreAllMocks();
    }
  });

  it("the dev server serves the portal over HTTP with a cookie for localhost", async () => {
    const portal = await createPortal();
    const server = createDevServer(portal.handle);
    await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
    const base = `http://127.0.0.1:${server.address().port}/api/portal`;
    try {
      const login = await fetch(`${base}/auth/login`, {
        method: "POST",
        headers: { "X-ENT-Portal": "1", "Content-Type": "application/json" },
        body: JSON.stringify({ password: BROTHER_PASSWORD }),
      });
      expect(login.status).toBe(200);
      const [cookie] = login.headers.getSetCookie();
      expect(cookie).toMatch(
        /^ent_portal=[^;]+; Path=\/api\/portal; Max-Age=2592000; HttpOnly; SameSite=Strict$/,
      );
      const session = await fetch(`${base}/auth/session`, {
        headers: { "X-ENT-Portal": "1", Cookie: cookie.split(";")[0] },
      });
      expect(await session.json()).toMatchObject({ authenticated: true, kind: "password" });
      expect((await fetch(`${base}/health`)).status).toBe(200);
    } finally {
      await new Promise((resolve) => server.close(resolve));
    }
  });

  it("refuses to start a request without the session secret on Vercel, naming no value", async () => {
    const errors = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      const handle = createPortalHandler({
        env: { VERCEL: "1", DATABASE_URL: process.env.DATABASE_URL },
      });
      const response = await handle(
        new Request("https://www.entcornell.com/api/portal/auth/session", {
          headers: { "X-ENT-Portal": "1" },
        }),
      );
      expect(response.status).toBe(500);
      expect((await response.json()).error.code).toBe("server_error");
      const logged = errors.mock.calls.flat().join("\n");
      expect(logged).toContain("PORTAL_SESSION_SECRET");
      expect(logged).toContain("PORTAL_PASSWORD_HASH");
      expect(logged).not.toContain(process.env.DATABASE_URL);
    } finally {
      vi.restoreAllMocks();
    }
  });
});
