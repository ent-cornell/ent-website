import { describe, expect, it } from "vitest";
import { verifyPassword } from "../../lib/auth/password.js";
import { sha256Hex } from "../../lib/ids.js";
import { ADMIN_PASSWORD, BROTHER_PASSWORD, createTestApp } from "../helpers/app.js";

describe("POST /admin/password", () => {
  it("stores the new hash, signs everyone out and keeps the caller signed in", async () => {
    const app = await createTestApp();
    const admin = await app.adminAccount();
    const brother = await app.login(BROTHER_PASSWORD);
    const member = await app.member();
    const result = await app.call("POST", "admin/password", {
      cookie: admin.cookie,
      body: { kind: "brother", password: "a new brother password" },
    });
    expect(result.status).toBe(200);
    expect(result.json).toEqual({ ok: true });
    const settings = await app.store.settings.get();
    expect(settings.sessionEpoch).toBe(1);
    expect(await verifyPassword("a new brother password", settings.passwordHash)).toBe(true);

    for (const cookie of [brother, member.cookie, admin.cookie]) {
      expect((await app.call("GET", "people", { cookie })).status).toBe(401);
    }
    expect((await app.call("GET", "people", { cookie: result.cookie })).status).toBe(200);
    expect(
      (await app.call("POST", "auth/login", { body: { password: BROTHER_PASSWORD } })).status,
    ).toBe(401);
    const fresh = await app.call("POST", "auth/login", {
      body: { password: "a new brother password" },
    });
    expect(fresh.json.kind).toBe("password");
  });

  it("re-issues a 12-hour session for the admin password", async () => {
    const app = await createTestApp();
    const cookie = await app.login(ADMIN_PASSWORD);
    const result = await app.call("POST", "admin/password", {
      cookie,
      body: { kind: "admin", password: "a new admin password" },
    });
    expect(result.headers.getSetCookie()[0]).toContain("Max-Age=43200");
    const session = await app.call("GET", "auth/session", { cookie: result.cookie });
    expect(session.json.kind).toBe("admin");
  });

  it("refuses short passwords, unknown kinds and the other kind's password", async () => {
    const app = await createTestApp();
    const cookie = await app.login(ADMIN_PASSWORD);
    const cases = [
      [{ kind: "brother", password: "short" }, { password: "too short (min 8 characters)" }],
      [{ kind: "root", password: "long enough" }, { kind: "not one of the options" }],
      [{ kind: "brother", password: ADMIN_PASSWORD }, { password: "same as the other password" }],
    ];
    for (const [body, fields] of cases) {
      const result = await app.call("POST", "admin/password", { cookie, body });
      expect(result.status).toBe(400);
      expect(result.json.error.fields).toEqual(fields);
    }
    expect((await app.store.settings.get()).sessionEpoch).toBe(0);
  });

  it("changes the password and signs everyone out in one store call", async () => {
    const app = await createTestApp();
    const cookie = await app.login(ADMIN_PASSWORD);
    // A store that changes them separately could keep a new password and the old sessions.
    const { settings } = app.store;
    app.store.settings = {
      ...settings,
      set: (values, options) => {
        if ("passwordHash" in values || "adminPasswordHash" in values) {
          throw new Error("password changed outside rotatePassword");
        }
        return settings.set(values, options);
      },
      bumpEpoch: () => {
        throw new Error("epoch bumped outside rotatePassword");
      },
    };
    const result = await app.call("POST", "admin/password", {
      cookie,
      body: { kind: "brother", password: "one call to change it" },
    });
    expect(result.status).toBe(200);
    const stored = await app.store.settings.get();
    expect(stored.sessionEpoch).toBe(1);
    expect(await verifyPassword("one call to change it", stored.passwordHash)).toBe(true);
  });

  it("is audited without the password", async () => {
    const app = await createTestApp();
    const cookie = await app.login(ADMIN_PASSWORD);
    await app.call("POST", "admin/password", {
      cookie,
      body: { kind: "brother", password: "audit-me-not-123" },
    });
    const [entry] = await app.store.audit.list({ limit: 1 });
    expect(entry).toMatchObject({
      action: "admin.password",
      actor: "Admin",
      details: { kind: "brother" },
    });
    expect(JSON.stringify(await app.store.audit.list())).not.toContain("audit-me-not-123");
  });
});

describe("invites", () => {
  it("are created with a one-time token, stored only as its hash", async () => {
    const app = await createTestApp();
    const { cookie } = await app.adminAccount();
    const person = await app.addPerson({ name: "Future Brother" });
    const result = await app.call("POST", "admin/invites", {
      cookie,
      body: {
        label: "Xi class",
        pledgeClass: "Xi",
        personId: person.id,
        maxUses: 3,
        expiresInDays: 7,
      },
    });
    expect(result.status).toBe(201);
    const { invite, token, url } = result.json;
    expect(token).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(url).toBe(`https://www.entcornell.com/portal/join#invite=${token}`);
    expect(invite).toMatchObject({
      label: "Xi class",
      pledgeClass: "Xi",
      personId: person.id,
      role: "member",
      maxUses: 3,
      uses: 0,
      valid: true,
      expiresAt: new Date(app.now().getTime() + 7 * 86400000).toISOString(),
    });
    expect(invite).not.toHaveProperty("tokenHash");
    expect(await app.store.invites.findByTokenHash(sha256Hex(token))).toMatchObject({
      id: invite.id,
    });
    expect(JSON.stringify(await app.store.audit.list())).not.toContain(token);
  });

  it("default to one use for 14 days as a member, and validate their limits", async () => {
    const app = await createTestApp({ env: { PORTAL_PUBLIC_URL: "https://preview.example/" } });
    const { cookie } = await app.adminAccount();
    const result = await app.call("POST", "admin/invites", { cookie, body: { label: "One" } });
    expect(result.json.invite).toMatchObject({ maxUses: 1, role: "member" });
    expect(result.json.url.startsWith("https://preview.example/portal/join#invite=")).toBe(true);
    const bad = await app.call("POST", "admin/invites", {
      cookie,
      body: { label: "", maxUses: 501, expiresInDays: 61, role: "owner", personId: "p_zzzzzzzzzz" },
    });
    expect(bad.json.error.fields).toEqual({
      label: "required",
      maxUses: "must be a whole number from 1 to 500",
      expiresInDays: "must be a whole number from 1 to 60",
      role: "not one of the options",
    });
    const ghost = await app.call("POST", "admin/invites", {
      cookie,
      body: { label: "Ghost", personId: "p_zzzzzzzzzz" },
    });
    expect(ghost.json.error.fields).toEqual({ personId: "unknown or deleted record" });
  });

  it("make an admin only for one named person, once, within 2 days", async () => {
    const app = await createTestApp();
    const { cookie } = await app.adminAccount();
    const person = await app.addPerson({ name: "Next President" });
    const loose = await app.call("POST", "admin/invites", {
      cookie,
      body: { label: "Exec", role: "admin", maxUses: 5, expiresInDays: 14 },
    });
    expect(loose.status).toBe(400);
    expect(loose.json.error.fields).toEqual({
      personId: "required for an admin invite",
      maxUses: "an admin invite works once",
      expiresInDays: "an admin invite lasts at most 2 days",
    });
    const result = await app.call("POST", "admin/invites", {
      cookie,
      body: { label: "Exec", role: "admin", personId: person.id },
    });
    expect(result.status).toBe(201);
    expect(result.json.invite).toMatchObject({
      role: "admin",
      maxUses: 1,
      personId: person.id,
      expiresAt: new Date(app.now().getTime() + 2 * 86400000).toISOString(),
    });
  });

  it("are revoked when the admin account that made them stops being an admin", async () => {
    const app = await createTestApp();
    const owner = await app.adminAccount();
    const maker = await app.adminAccount();
    const invite = (label) =>
      app.call("POST", "admin/invites", { cookie: maker.cookie, body: { label } });
    const open = await invite("Open");
    const usedUp = await invite("Used");
    await app.store.invites.consume(sha256Hex(usedUp.json.token));
    const kept = await app.call("POST", "admin/invites", {
      cookie: owner.cookie,
      body: { label: "Owner's" },
    });
    expect(await app.store.invites.findByTokenHash(sha256Hex(open.json.token))).toMatchObject({
      createdByAccountId: maker.account.id,
    });

    const demoted = await app.call("PATCH", `admin/accounts/${maker.account.id}`, {
      cookie: owner.cookie,
      body: { role: "member" },
    });
    expect(demoted.status).toBe(200);
    const check = (token) => app.call("POST", "auth/invite", { body: { token } });
    expect((await check(open.json.token)).json).toMatchObject({ valid: false, reason: "revoked" });
    expect((await check(kept.json.token)).json.valid).toBe(true);
    const [entry] = await app.store.audit.list({ limit: 1 });
    expect(entry.details).toMatchObject({ role: "member", revokedInvites: 1 });

    // Disabling does the same.
    const other = await app.adminAccount();
    const later = await app.call("POST", "admin/invites", {
      cookie: other.cookie,
      body: { label: "Later" },
    });
    await app.call("PATCH", `admin/accounts/${other.account.id}`, {
      cookie: owner.cookie,
      body: { status: "disabled" },
    });
    expect((await check(later.json.token)).json.valid).toBe(false);
  });

  it("are checked publicly without being used up", async () => {
    const app = await createTestApp();
    const { cookie } = await app.adminAccount();
    const { json } = await app.call("POST", "admin/invites", {
      cookie,
      body: { label: "Xi class", pledgeClass: "Xi" },
    });
    for (let check = 0; check < 3; check += 1) {
      const result = await app.call("POST", "auth/invite", { body: { token: json.token } });
      expect(result.json).toEqual({
        valid: true,
        reason: null,
        label: "Xi class",
        pledgeClass: "Xi",
        expiresAt: json.invite.expiresAt,
      });
    }
    expect((await app.store.invites.list())[0].uses).toBe(0);
    const unknown = await app.call("POST", "auth/invite", {
      body: { token: "AAAAAAAAAAAAAAAAAAAAAAAA" },
    });
    expect(unknown.json).toMatchObject({ valid: false, reason: "unknown", label: null });
    // The token never travels in a URL: the old query form is gone.
    const inQuery = await app.call("GET", `auth/invite?token=${json.token}`);
    expect(inQuery.status).not.toBe(200);
    expect(inQuery.json).not.toHaveProperty("valid");
  });

  it("are listed and revoked", async () => {
    const app = await createTestApp();
    const { cookie } = await app.adminAccount();
    const { json } = await app.call("POST", "admin/invites", { cookie, body: { label: "Xi" } });
    const revoked = await app.call("POST", `admin/invites/${json.invite.id}/revoke`, { cookie });
    expect(revoked.json.invite).toMatchObject({ id: json.invite.id, valid: false });
    expect(revoked.json.invite.revokedAt).not.toBeNull();
    const list = await app.call("GET", "admin/invites", { cookie });
    expect(list.json.invites).toEqual([
      expect.objectContaining({ id: json.invite.id, valid: false }),
    ]);
    const check = await app.call("POST", "auth/invite", { body: { token: json.token } });
    expect(check.json).toMatchObject({ valid: false, reason: "revoked" });
    const missing = await app.call("POST", "admin/invites/inv_zzzzzzzzzz/revoke", { cookie });
    expect(missing.status).toBe(404);
  });

  it("report expired invites as no longer valid", async () => {
    const app = await createTestApp();
    const { cookie } = await app.adminAccount();
    const { json } = await app.call("POST", "admin/invites", {
      cookie,
      body: { label: "Soon", expiresInDays: 1 },
    });
    app.advance(86401);
    const check = await app.call("POST", "auth/invite", { body: { token: json.token } });
    expect(check.json).toMatchObject({ valid: false, reason: "expired" });
  });
});

describe("accounts", () => {
  it("are listed by status", async () => {
    const app = await createTestApp();
    const { cookie } = await app.adminAccount();
    const pending = await app.addAccount({ status: "pending", requestNote: "Xi class" });
    const list = await app.call("GET", "admin/accounts?status=pending", { cookie });
    expect(list.json.accounts).toEqual([
      expect.objectContaining({
        id: pending.id,
        requestNote: "Xi class",
        googleSub: pending.googleSub,
      }),
    ]);
    const bad = await app.call("GET", "admin/accounts?status=weird", { cookie });
    expect(bad.status).toBe(400);
    const all = await app.call("GET", "admin/accounts", { cookie });
    expect(all.json.accounts).toHaveLength(2);
  });

  it("are approved, promoted, linked and unlinked, with an audit entry each time", async () => {
    const app = await createTestApp();
    const { cookie } = await app.adminAccount();
    const target = await app.addAccount({ status: "pending", verifiedVia: null });
    const person = await app.addPerson({ name: "Linked Person" });
    const approved = await app.call("PATCH", `admin/accounts/${target.id}`, {
      cookie,
      body: { status: "active", role: "admin", personId: person.id },
    });
    expect(approved.json.account).toMatchObject({
      status: "active",
      role: "admin",
      personId: person.id,
      verifiedVia: "admin",
    });
    const unlinked = await app.call("PATCH", `admin/accounts/${target.id}`, {
      cookie,
      body: { personId: null },
    });
    expect(unlinked.json.account.personId).toBeNull();
    const actions = (await app.store.audit.list()).map((entry) => entry.action);
    expect(actions).toEqual(["account.update", "account.update"]);
  });

  it("can't link a person another account holds", async () => {
    const app = await createTestApp();
    const { cookie, person } = await app.adminAccount();
    const target = await app.addAccount({ status: "pending" });
    const result = await app.call("PATCH", `admin/accounts/${target.id}`, {
      cookie,
      body: { status: "active", personId: person.id },
    });
    expect(result.status).toBe(409);
    expect(result.json.error.fields).toEqual({ personId: "already used" });
    expect(await app.store.accounts.get(target.id)).toMatchObject({
      status: "pending",
      personId: null,
    });
  });

  it("check If-Match against the account's version", async () => {
    const app = await createTestApp();
    const { cookie } = await app.adminAccount();
    const target = await app.addAccount({ status: "pending" });
    const stale = await app.call("PATCH", `admin/accounts/${target.id}`, {
      cookie,
      headers: { "If-Match": "7" },
      body: { status: "active" },
    });
    expect(stale.status).toBe(409);
    expect(stale.json.error.code).toBe("version_conflict");
  });

  it("answer 404 for unknown ids and 400 for empty changes", async () => {
    const app = await createTestApp();
    const { cookie, account } = await app.adminAccount();
    expect(
      (await app.call("PATCH", "admin/accounts/a_zzzzzzzzzz", { cookie, body: { role: "member" } }))
        .status,
    ).toBe(404);
    expect(
      (await app.call("PATCH", "admin/accounts/nope", { cookie, body: { role: "member" } })).status,
    ).toBe(404);
    expect(
      (await app.call("PATCH", `admin/accounts/${account.id}`, { cookie, body: {} })).status,
    ).toBe(400);
  });

  it("can't be put back to pending", async () => {
    const app = await createTestApp();
    const { cookie } = await app.adminAccount();
    const member = await app.member();
    const result = await app.call("PATCH", `admin/accounts/${member.account.id}`, {
      cookie,
      body: { status: "pending" },
    });
    expect(result.status).toBe(400);
    expect(result.json.error.fields).toEqual({ status: "not one of the options" });
    expect((await app.store.accounts.get(member.account.id)).status).toBe("active");
  });

  it("disable a member, who is signed out at once", async () => {
    const app = await createTestApp();
    const admin = await app.adminAccount();
    const member = await app.member();
    await app.call("PATCH", `admin/accounts/${member.account.id}`, {
      cookie: admin.cookie,
      body: { status: "disabled" },
    });
    expect((await app.call("GET", "people", { cookie: member.cookie })).status).toBe(401);
  });
});

describe("admin data tools", () => {
  it("list the audit log newest first, with a limit", async () => {
    const app = await createTestApp();
    const { cookie } = await app.adminAccount();
    for (const name of ["A", "B", "C"]) {
      await app.call("POST", "ventures", { cookie, body: { name } });
    }
    const { json } = await app.call("GET", "admin/audit?limit=2", { cookie });
    expect(json.entries).toHaveLength(2);
    expect(json.entries[0].id).toBeGreaterThan(json.entries[1].id);
    const older = await app.call("GET", `admin/audit?beforeId=${json.entries[1].id}`, { cookie });
    expect(older.json.entries).toHaveLength(1);
    for (const query of ["limit=0", "limit=501", "limit=abc", "beforeId=-1"]) {
      expect((await app.call("GET", `admin/audit?${query}`, { cookie })).status).toBe(400);
    }
  });

  it("keep sign-in entries 180 days and record changes for good", async () => {
    const app = await createTestApp();
    await app.call("POST", "auth/login", { body: { password: "wrong password" } });
    const admin = await app.adminAccount();
    await app.call("POST", "ventures", { cookie: admin.cookie, body: { name: "Kept" } });
    app.advance(179 * 24 * 60 * 60);
    await app.call("POST", "auth/login", { body: { password: "still wrong" } });
    expect(await app.store.audit.list()).toHaveLength(3);
    app.advance(2 * 24 * 60 * 60);
    await app.call("POST", "auth/login", { body: { password: "wrong again" } });
    const actions = (await app.store.audit.list()).map((entry) => entry.action);
    expect(actions).toEqual(["auth.login", "auth.login", "record.create"]);
  });

  it("save the announcement", async () => {
    const app = await createTestApp();
    const { cookie } = await app.adminAccount();
    const saved = await app.call("PUT", "admin/settings", {
      cookie,
      body: { announcement: "  Chapter at 7  " },
    });
    expect(saved.json).toEqual({ announcement: "Chapter at 7" });
    expect((await app.store.settings.get()).announcement).toBe("Chapter at 7");
    const cleared = await app.call("PUT", "admin/settings", { cookie, body: { announcement: "" } });
    expect(cleared.json).toEqual({ announcement: "" });
    const unknown = await app.call("PUT", "admin/settings", {
      cookie,
      body: { passwordHash: "x" },
    });
    expect(unknown.json.error.fields).toEqual({ passwordHash: "unknown field" });
  });

  it("export everything and import it back", async () => {
    const app = await createTestApp();
    const { cookie } = await app.adminAccount();
    const venture = await app.addRecord("ventures", { name: "Acme" });
    const gone = await app.addRecord("ventures", { name: "Gone" });
    await app.store.softDelete("ventures", gone.id, { actor: "Seed" });
    const exported = await app.call("GET", "admin/export", { cookie });
    const exportedIds = exported.json.collections.ventures.map((item) => item.id);
    expect(exportedIds.sort()).toEqual([venture.id, gone.id].sort());
    expect(JSON.stringify(exported.json)).not.toMatch(/passwordHash|googleSub|tokenHash/);

    const changed = exported.json.collections.ventures.map((item) =>
      item.id === venture.id ? { ...item, tagline: "Imported" } : item,
    );
    const imported = await app.call("POST", "admin/import", {
      cookie,
      body: { collections: { ...exported.json.collections, ventures: changed } },
    });
    expect(imported.status).toBe(200);
    expect(imported.json.skipped).toEqual({ ventures: 1 });
    expect(imported.json.imported.ventures).toEqual({ inserted: 0, updated: 1 });
    expect((await app.store.get("ventures", venture.id)).tagline).toBe("Imported");
    expect(await app.store.get("ventures", gone.id)).toBeNull();
  });

  it("leave records deleted since the export alone, counting them as skipped", async () => {
    const app = await createTestApp();
    const { cookie } = await app.adminAccount();
    const venture = await app.addRecord("ventures", { name: "Acme" });
    const exported = await app.call("GET", "admin/export", { cookie });
    await app.store.softDelete("ventures", venture.id, { actor: "Admin" });
    const imported = await app.call("POST", "admin/import", { cookie, body: exported.json });
    expect(exported.json.exportedAt).toBeTruthy();
    expect(imported.status).toBe(200);
    expect(imported.json.imported.ventures).toEqual({ inserted: 0, updated: 0 });
    expect(imported.json.skipped).toEqual({ ventures: 1 });
    expect(await app.store.get("ventures", venture.id)).toBeNull();
    expect(await app.store.get("ventures", venture.id, { includeDeleted: true })).toMatchObject({
      updatedBy: "Admin",
    });
  });

  it("refuse imports with unknown keys or bad records", async () => {
    const app = await createTestApp();
    const { cookie } = await app.adminAccount();
    const extra = await app.call("POST", "admin/import", {
      cookie,
      body: { collections: {}, mode: "replace" },
    });
    expect(extra.json.error.fields).toEqual({ mode: "unknown field" });
    const ghost = await app.call("POST", "admin/import", {
      cookie,
      body: {
        collections: {
          ventures: [{ id: "v_abcdefghij", name: "A", founderIds: ["p_zzzzzzzzzz"] }],
        },
      },
    });
    expect(ghost.status).toBe(400);
    expect(await app.store.list("ventures")).toEqual([]);
  });

  it("accept imports up to 4 MB, beyond the 256 KB JSON limit", async () => {
    const app = await createTestApp();
    const { cookie } = await app.adminAccount();
    const resources = Array.from({ length: 500 }, (_, index) => ({
      id: `r_${String(index).padStart(10, "0")}`,
      title: `Resource ${index}`,
      category: "nme",
      description: "x".repeat(600),
    }));
    const result = await app.call("POST", "admin/import", {
      cookie,
      body: { collections: { resources } },
    });
    expect(result.status).toBe(200);
    expect(result.json.imported.resources.inserted).toBe(500);
  });
});
