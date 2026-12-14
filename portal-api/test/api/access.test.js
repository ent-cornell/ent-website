import { describe, expect, it } from "vitest";
import {
  accessError,
  canChangeAccount,
  canEditRecord,
  canSeeRecord,
  isAdmin,
} from "../../lib/access.js";
import {
  SIGNED_OUT,
  accountPrincipal,
  adminActor,
  adminPrincipal,
  passwordPrincipal,
} from "../../lib/auth/principal.js";
import { ADMIN_PASSWORD, BROTHER_PASSWORD, createTestApp } from "../helpers/app.js";

const accountWith = (fields) => ({
  id: "a_member0001",
  role: "member",
  status: "active",
  personId: "p_member0001",
  name: "Member",
  ...fields,
});

const principals = {
  none: SIGNED_OUT,
  password: passwordPrincipal({}),
  pending: accountPrincipal(accountWith({ status: "pending", personId: null }), null, {}),
  member: accountPrincipal(accountWith(), { id: "p_member0001", name: "Pat Member" }, {}),
  adminAccount: accountPrincipal(accountWith({ id: "a_admin00001", role: "admin" }), null, {}),
  adminPassword: adminPrincipal({}, null),
};

const LEVELS = ["public", "session", "read", "write", "admin"];
const codeFor = (principal, level) => accessError(principal, level)?.code ?? "ok";

describe("the access matrix", () => {
  it("matches SPEC v2 for every principal and access level", () => {
    const table = Object.fromEntries(
      Object.entries(principals).map(([name, principal]) => [
        name,
        LEVELS.map((level) => codeFor(principal, level)),
      ]),
    );
    expect(table).toEqual({
      none: ["ok", "unauthenticated", "unauthenticated", "unauthenticated", "unauthenticated"],
      password: ["ok", "ok", "ok", "sign_in_required", "sign_in_required"],
      pending: ["ok", "ok", "pending_approval", "pending_approval", "pending_approval"],
      member: ["ok", "ok", "ok", "ok", "forbidden"],
      adminAccount: ["ok", "ok", "ok", "ok", "ok"],
      adminPassword: ["ok", "ok", "ok", "ok", "ok"],
    });
  });

  it("lets a member edit only their own person, but any other record", () => {
    const own = { id: "p_member0001" };
    const other = { id: "p_other00001" };
    expect(canEditRecord(principals.member, "people", own)).toBe(true);
    expect(canEditRecord(principals.member, "people", other)).toBe(false);
    expect(canEditRecord(principals.member, "ventures", { id: "v_any0000001" })).toBe(true);
    expect(canEditRecord(principals.adminAccount, "people", other)).toBe(true);
    expect(canEditRecord(principals.password, "ventures", {})).toBe(false);
    expect(canEditRecord(principals.pending, "ventures", {})).toBe(false);
  });

  it("shows hidden people only to admins and the person themselves", () => {
    const hidden = { id: "p_member0001", hidden: true };
    const hiddenOther = { id: "p_other00001", hidden: true };
    expect(canSeeRecord(principals.member, "people", hidden)).toBe(true);
    expect(canSeeRecord(principals.member, "people", hiddenOther)).toBe(false);
    expect(canSeeRecord(principals.password, "people", hiddenOther)).toBe(false);
    expect(canSeeRecord(principals.adminPassword, "people", hiddenOther)).toBe(true);
    expect(canSeeRecord(principals.password, "ventures", { hidden: true })).toBe(true);
  });

  it("never treats a pending admin account as an admin", () => {
    const pendingAdmin = accountPrincipal(
      accountWith({ role: "admin", status: "pending" }),
      null,
      {},
    );
    expect(isAdmin(pendingAdmin)).toBe(false);
    expect(codeFor(pendingAdmin, "admin")).toBe("pending_approval");
  });

  it("stops an admin account from demoting or disabling itself", () => {
    const self = { id: "a_admin00001" };
    const admin = principals.adminAccount;
    expect(canChangeAccount(admin, self, { role: "member" })).toBe(false);
    expect(canChangeAccount(admin, self, { status: "disabled" })).toBe(false);
    expect(canChangeAccount(admin, self, { status: "pending" })).toBe(false);
    expect(canChangeAccount(admin, self, { role: "admin", status: "active" })).toBe(true);
    expect(canChangeAccount(admin, { id: "a_other00001" }, { role: "member" })).toBe(true);
    expect(canChangeAccount(principals.adminPassword, self, { role: "member" })).toBe(true);
    expect(canChangeAccount(principals.member, { id: "a_other00001" }, {})).toBe(false);
  });
});

describe("actors", () => {
  it("name members by their person, then their account", () => {
    expect(principals.member.actor).toBe("Pat Member");
    expect(accountPrincipal(accountWith({ name: "Google Name" }), null, {}).actor).toBe(
      "Google Name",
    );
    expect(accountPrincipal(accountWith({ name: null }), null, {}).actor).toBe("Member");
  });

  it("name the admin password 'Admin' plus the X-Portal-Actor header", () => {
    expect(adminActor(null)).toBe("Admin");
    expect(adminActor("  ")).toBe("Admin");
    expect(adminActor("Jos%C3%A9%20P")).toBe("Admin (José P)");
    expect(adminActor("100% sure")).toBe("Admin (100% sure)");
    expect(adminActor("a\u0000b\nc")).toBe("Admin (abc)");
    expect(adminActor("x".repeat(200))).toBe(`Admin (${"x".repeat(80)})`);
  });
});

describe("the brother password", () => {
  it("reads but never writes", async () => {
    const app = await createTestApp();
    const cookie = await app.login(BROTHER_PASSWORD);
    const person = await app.addPerson();
    expect((await app.call("GET", "people", { cookie })).status).toBe(200);
    expect((await app.call("GET", "bootstrap", { cookie })).status).toBe(200);
    const writes = [
      ["POST", "ventures", { name: "A" }],
      ["PATCH", `people/${person.id}`, { headline: "x" }],
      ["DELETE", `people/${person.id}`],
      ["POST", `people/${person.id}/restore`],
      ["POST", "me/profile", { name: "x" }],
      ["POST", "me/review"],
      ["PATCH", "me/request", { note: "x" }],
      ["POST", "admin/invites", { label: "x" }],
      ["GET", "admin/audit"],
    ];
    for (const [method, route, body] of writes) {
      const result = await app.call(method, route, { cookie, body });
      expect(result.status).toBe(403);
      expect(result.json.error.code).toBe("sign_in_required");
    }
  });

  it("can't upload photos", async () => {
    const app = await createTestApp();
    const cookie = await app.login(BROTHER_PASSWORD);
    const result = await app.call("POST", "photos", {
      cookie,
      raw: new Uint8Array([0xff, 0xd8, 0xff, 0xe0]),
    });
    expect(result.json.error.code).toBe("sign_in_required");
  });
});

describe("pending accounts", () => {
  it("reach only the session, /me, their request and sign-out", async () => {
    const app = await createTestApp();
    const created = await app.addAccount({ status: "pending" });
    const cookie = await app.sessionCookie({ accountId: created.id });
    const allowed = [
      ["GET", "auth/session"],
      ["GET", "me"],
      ["PATCH", "me/request", { note: "Fall 2025 class, ask Sam" }],
      ["POST", "auth/logout"],
    ];
    for (const [method, route, body] of allowed) {
      expect((await app.call(method, route, { cookie, body })).status).toBe(200);
    }
    const blocked = [
      ["GET", "bootstrap"],
      ["GET", "people"],
      ["GET", "lineage"],
      ["GET", "match"],
      ["POST", "ventures", { name: "A" }],
      ["POST", "me/profile", { name: "A" }],
      ["GET", "admin/accounts"],
    ];
    for (const [method, route, body] of blocked) {
      const result = await app.call(method, route, { cookie, body });
      expect(result.status).toBe(403);
      expect(result.json.error.code).toBe("pending_approval");
    }
  });

  it("can explain who they are in up to 500 characters", async () => {
    const app = await createTestApp();
    const created = await app.addAccount({ status: "pending" });
    const cookie = await app.sessionCookie({ accountId: created.id });
    const saved = await app.call("PATCH", "me/request", { cookie, body: { note: "  Xi class  " } });
    expect(saved.json.account.requestNote).toBe("Xi class");
    const long = await app.call("PATCH", "me/request", { cookie, body: { note: "x".repeat(501) } });
    expect(long.status).toBe(400);
    expect(long.json.error.fields).toEqual({ note: "too long (max 500 characters)" });
  });

  it("send at most 5 new notes a day; an unchanged one changes and logs nothing", async () => {
    const app = await createTestApp();
    const created = await app.addAccount({ status: "pending" });
    const cookie = await app.sessionCookie({ accountId: created.id });
    const send = (note) => app.call("PATCH", "me/request", { cookie, body: { note } });
    const requests = async () =>
      (await app.store.audit.list()).filter((entry) => entry.action === "account.request");

    const first = await send("Xi class");
    const again = await send("  Xi class ");
    expect(again.status).toBe(200);
    expect(again.json.account.version).toBe(first.json.account.version);
    expect(await requests()).toHaveLength(1);
    for (let note = 2; note <= 5; note += 1) expect((await send(`Note ${note}`)).status).toBe(200);
    const blocked = await send("Note 6");
    expect(blocked.status).toBe(429);
    expect(blocked.headers.get("retry-after")).not.toBeNull();
    expect((await send("Note 5")).status).toBe(200);
    expect(await requests()).toHaveLength(5);
    app.advance(24 * 60 * 60 + 1);
    expect((await send("Note 6")).status).toBe(200);
  });

  it("can't change a request once approved", async () => {
    const app = await createTestApp();
    const { cookie } = await app.member();
    const result = await app.call("PATCH", "me/request", { cookie, body: { note: "hi" } });
    expect(result.status).toBe(409);
  });
});

describe("active members", () => {
  it("show a hidden member's name on records only to admins and themself, and never pass as the admin password", async () => {
    const app = await createTestApp();
    const hidden = await app.member({ person: { name: "Private Brother", hidden: true } });
    const created = await app.call("POST", "ventures", {
      cookie: hidden.cookie,
      body: { name: "Quiet Co" },
    });
    expect(created.json.item).toMatchObject({
      createdBy: "Private Brother",
      updatedBy: "Private Brother",
    });
    const reader = await app.member();
    const seen = await app.call("GET", `ventures/${created.json.item.id}`, {
      cookie: reader.cookie,
    });
    expect(seen.json.item).toMatchObject({ createdBy: "A member", updatedBy: "A member" });
    expect(JSON.stringify(seen.json)).not.toContain("Private Brother");
    // Admins see who it was, on the record and in the audit log.
    const [entry] = await app.store.audit.list({ limit: 1 });
    expect(entry).toMatchObject({ actor: "Private Brother", accountId: hidden.account.id });

    const lookalike = await app.member({ person: { name: "Admin Team" } });
    const edited = await app.call("PATCH", `ventures/${created.json.item.id}`, {
      cookie: lookalike.cookie,
      body: { tagline: "Edited" },
    });
    expect(edited.json.item.updatedBy).toBe("Admin Team (member)");
    const admin = await app.login(ADMIN_PASSWORD);
    const byPassword = await app.call("PATCH", `ventures/${created.json.item.id}`, {
      cookie: admin,
      body: { tagline: "By the admin password" },
    });
    expect(byPassword.json.item.updatedBy).toBe("Admin");
  });

  it("edit their own profile, not someone else's", async () => {
    const app = await createTestApp();
    const { person, cookie } = await app.member();
    const other = await app.addPerson({ name: "Someone Else" });
    const own = await app.call("PATCH", `people/${person.id}`, {
      cookie,
      body: { headline: "Hi" },
    });
    expect(own.status).toBe(200);
    expect(own.json.item.headline).toBe("Hi");
    const theirs = await app.call("PATCH", `people/${other.id}`, {
      cookie,
      body: { headline: "x" },
    });
    expect(theirs.status).toBe(403);
    expect(theirs.json.error.code).toBe("forbidden");
  });

  it("create and edit other collections", async () => {
    const app = await createTestApp();
    const { cookie } = await app.member();
    const created = await app.call("POST", "ventures", { cookie, body: { name: "Acme" } });
    expect(created.status).toBe(201);
    const id = created.json.item.id;
    const edited = await app.call("PATCH", `ventures/${id}`, {
      cookie,
      body: { tagline: "Rockets" },
    });
    expect(edited.json.item).toMatchObject({ tagline: "Rockets", updatedBy: "Test Brother" });
    const person = await app.call("POST", "people", {
      cookie,
      body: { name: "New", status: "alumni" },
    });
    expect(person.status).toBe(201);
  });

  it("can't delete, restore or set adminOnly fields", async () => {
    const app = await createTestApp();
    const { person, cookie } = await app.member();
    const venture = await app.addRecord("ventures", { name: "Acme" });
    expect((await app.call("DELETE", `ventures/${venture.id}`, { cookie })).status).toBe(403);
    expect((await app.call("POST", `ventures/${venture.id}/restore`, { cookie })).status).toBe(403);
    const hidden = await app.call("PATCH", `people/${person.id}`, {
      cookie,
      body: { hidden: true },
    });
    expect(hidden.status).toBe(400);
    expect(hidden.json.error.fields).toEqual({ hidden: "admin only" });
  });

  it("can't name a pledge class or set its semester, which decide who turns active and when", async () => {
    const app = await createTestApp();
    const { cookie } = await app.member();
    const xi = await app.addRecord("classes", { name: "Xi", semester: "Fall 2026" });
    const edited = await app.call("PATCH", `classes/${xi.id}`, {
      cookie,
      body: { semester: "Spring 2027" },
    });
    expect(edited.status).toBe(400);
    expect(edited.json.error.fields).toEqual({ semester: "admin only" });
    // A rename would move every member of the class to another class's semester.
    const renamed = await app.call("PATCH", `classes/${xi.id}`, {
      cookie,
      body: { name: "Nu" },
    });
    expect(renamed.status).toBe(400);
    expect(renamed.json.error.fields).toEqual({ name: "admin only" });
    const created = await app.call("POST", "classes", {
      cookie,
      body: { name: "Pi", semester: "Fall 2020" },
    });
    expect(created.status).toBe(400);
    expect(created.json.error.fields).toEqual({ name: "admin only", semester: "admin only" });
    const notes = await app.call("PATCH", `classes/${xi.id}`, {
      cookie,
      body: { notes: "Fall 2026 new members" },
    });
    expect(notes.status).toBe(200);
    const admin = await app.adminAccount();
    const byAdmin = await app.call("PATCH", `classes/${xi.id}`, {
      cookie: admin.cookie,
      body: { semester: "Spring 2027" },
    });
    expect(byAdmin.status).toBe(200);
  });

  it("can't reach admin endpoints", async () => {
    const app = await createTestApp();
    const { cookie } = await app.member();
    for (const route of [
      "admin/audit",
      "admin/deleted",
      "admin/export",
      "admin/accounts",
      "admin/invites",
    ]) {
      const result = await app.call("GET", route, { cookie });
      expect(result.status).toBe(403);
      expect(result.json.error.code).toBe("forbidden");
    }
  });
});

describe("admins", () => {
  it("do everything, through a Google admin account or the admin password", async () => {
    const app = await createTestApp();
    const viaAccount = (await app.adminAccount()).cookie;
    const viaPassword = await app.login(ADMIN_PASSWORD);
    for (const cookie of [viaAccount, viaPassword]) {
      const person = await app.addPerson();
      const patched = await app.call("PATCH", `people/${person.id}`, {
        cookie,
        body: { hidden: true },
      });
      expect(patched.json.item.hidden).toBe(true);
      expect((await app.call("DELETE", `people/${person.id}`, { cookie })).json).toEqual({
        ok: true,
      });
      const restored = await app.call("POST", `people/${person.id}/restore`, { cookie });
      expect(restored.json.item.deletedAt).toBeNull();
      expect((await app.call("GET", "admin/audit", { cookie })).status).toBe(200);
    }
  });

  it("record the admin password's actor from X-Portal-Actor", async () => {
    const app = await createTestApp();
    const cookie = await app.login(ADMIN_PASSWORD);
    const result = await app.call("POST", "ventures", {
      cookie,
      headers: { "X-Portal-Actor": "Jos%C3%A9" },
      body: { name: "Acme" },
    });
    expect(result.json.item.createdBy).toBe("Admin (José)");
  });

  it("can't demote or disable their own account", async () => {
    const app = await createTestApp();
    const { account, cookie } = await app.adminAccount();
    for (const body of [{ role: "member" }, { status: "disabled" }]) {
      const result = await app.call("PATCH", `admin/accounts/${account.id}`, { cookie, body });
      expect(result.status).toBe(403);
      expect(result.json.error.code).toBe("forbidden");
    }
    expect((await app.store.accounts.get(account.id)).role).toBe("admin");
  });
});
