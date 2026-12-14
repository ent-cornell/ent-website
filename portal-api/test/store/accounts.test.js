import { createHash, randomBytes } from "node:crypto";
import { describe, expect, it } from "vitest";
import { inviteCodeHash } from "../../lib/auth/inviteCode.js";
import { minimal, newId, testDatabase } from "./helpers.js";

const db = testDatabase();

let subject = 0;
function googleAccount(overrides = {}) {
  subject += 1;
  return {
    googleSub: `10000000000000000000${subject}`,
    email: `member${subject}@example.com`,
    emailVerified: true,
    name: "Ada Example",
    pictureUrl: "https://example.com/picture.png",
    ...overrides,
  };
}

function tokenHash() {
  return createHash("sha256").update(randomBytes(32).toString("base64url")).digest("hex");
}

const inDays = (days) => new Date(Date.now() + days * 86_400_000);

describe("accounts", () => {
  it("creates a pending member by default and finds it every way", async () => {
    const { store } = db;
    const person = await store.create("people", minimal("people"));
    const created = await store.accounts.create(googleAccount({ personId: person.id }));
    expect(created).toMatchObject({
      googleSub: expect.any(String),
      emailVerified: true,
      personId: person.id,
      role: "member",
      status: "pending",
      verifiedVia: null,
      requestNote: null,
      lastLoginAt: null,
      version: 1,
    });
    expect(created.id).toMatch(/^a_[a-z0-9]{10}$/);
    expect(await store.accounts.get(created.id)).toEqual(created);
    expect(await store.accounts.findByGoogleSub(created.googleSub)).toEqual(created);
    expect(await store.accounts.getByPersonId(person.id)).toEqual(created);
    expect(await store.accounts.findByGoogleSub("unknown")).toBeNull();
    expect(await store.accounts.get(newId("people"))).toBeNull();
  });

  it("refuses a second account for the same Google subject or person", async () => {
    const { store } = db;
    const person = await store.create("people", minimal("people"));
    const first = await store.accounts.create(googleAccount({ personId: person.id }));
    await expect(
      store.accounts.create(googleAccount({ googleSub: first.googleSub })),
    ).rejects.toMatchObject({ code: "conflict", details: { field: "googleSub" } });
    await expect(
      store.accounts.create(googleAccount({ personId: person.id })),
    ).rejects.toMatchObject({ code: "conflict", details: { field: "personId" } });
  });

  it("checks role, status, verifiedVia, the person and unknown fields", async () => {
    const { store } = db;
    const bad = [
      [{ role: "owner" }, "invalid", { field: "role" }],
      [{ status: "banned" }, "invalid", { field: "status" }],
      [{ verifiedVia: "magic" }, "invalid", { field: "verifiedVia" }],
      [{ emailVerified: "yes" }, "invalid", { field: "emailVerified" }],
      [{ personId: newId("people") }, "invalid_ref", { field: "personId" }],
      [{ token: "x" }, "invalid", { fields: ["token"] }],
      [{ googleSub: "" }, "invalid", { fields: ["googleSub"] }],
    ];
    for (const [fields, code, details] of bad) {
      await expect(store.accounts.create(googleAccount(fields))).rejects.toMatchObject({
        code,
        details,
      });
    }
  });

  it("updates with optimistic versions and never changes the Google subject", async () => {
    const { store } = db;
    const account = await store.accounts.create(googleAccount());
    const approved = await store.accounts.update(
      account.id,
      { status: "active", role: "admin", verifiedVia: "admin" },
      { expectedVersion: 1 },
    );
    expect(approved).toMatchObject({ status: "active", role: "admin", version: 2 });
    await expect(
      store.accounts.update(account.id, { status: "disabled" }, { expectedVersion: 1 }),
    ).rejects.toMatchObject({ code: "version_conflict", details: { currentVersion: 2 } });
    await expect(store.accounts.update(account.id, { googleSub: "other" })).rejects.toMatchObject({
      code: "invalid",
      details: { fields: ["googleSub"] },
    });
    await expect(store.accounts.update(newId("people"), { name: "x" })).rejects.toMatchObject({
      code: "not_found",
    });
    // Saving the same values is not an edit.
    const same = await store.accounts.update(account.id, { status: "active" });
    expect(same.version).toBe(2);
  });

  it("lists accounts oldest first, optionally by status", async () => {
    const { store } = db;
    const pending = await store.accounts.create(googleAccount());
    const active = await store.accounts.create(googleAccount({ status: "active" }));
    expect((await store.accounts.list()).map((account) => account.id)).toEqual([
      pending.id,
      active.id,
    ]);
    expect(await store.accounts.list({ status: "active" })).toEqual([active]);
    expect(await store.accounts.list({ status: "disabled" })).toEqual([]);
  });

  it("links and unlinks a person, refusing one another account holds", async () => {
    const { store } = db;
    const person = await store.create("people", minimal("people"));
    const holder = await store.accounts.create(googleAccount({ status: "active" }));
    const other = await store.accounts.create(googleAccount());

    const linked = await store.accounts.linkPerson(holder.id, person.id);
    expect(linked).toMatchObject({ personId: person.id, version: 2 });
    await expect(store.accounts.linkPerson(other.id, person.id)).rejects.toMatchObject({
      code: "conflict",
      details: { field: "personId", accountId: holder.id },
    });
    // Relinking the same pair is fine.
    expect((await store.accounts.linkPerson(holder.id, person.id)).personId).toBe(person.id);

    const deleted = await store.create("people", minimal("people"));
    await store.softDelete("people", deleted.id);
    await expect(store.accounts.linkPerson(other.id, deleted.id)).rejects.toMatchObject({
      code: "invalid_ref",
      details: { field: "personId" },
    });
    await expect(store.accounts.linkPerson(newId("people"), person.id)).rejects.toMatchObject({
      code: "not_found",
    });

    expect((await store.accounts.linkPerson(holder.id, null)).personId).toBeNull();
    expect((await store.accounts.linkPerson(other.id, person.id)).personId).toBe(person.id);
  });

  it("creates one profile per account, even when two saves race", async () => {
    const { store } = db;
    const account = await store.accounts.create({
      googleSub: "g-race",
      email: "race@example.com",
      emailVerified: true,
      status: "active",
    });
    const save = (name) =>
      store.accounts.createProfile(account.id, minimal("people", { name }), { actor: name });
    const results = await Promise.allSettled([save("Race One"), save("Race Two")]);
    expect(results.map((result) => result.status).sort()).toEqual(["fulfilled", "rejected"]);
    expect(results.find((result) => result.status === "rejected").reason).toMatchObject({
      code: "conflict",
      details: { field: "personId", reason: "already_linked" },
    });
    const { account: linked, person } = results.find((r) => r.status === "fulfilled").value;
    expect(linked.personId).toBe(person.id);
    expect(person).toMatchObject({ claimed: true, enrichedFields: [] });
    expect(person.reviewedAt).not.toBeNull();
    expect((await store.list("people")).map((row) => row.id)).toEqual([person.id]);
  });

  it("makes the member the author of their profile, linked only to people they can see", async () => {
    const { store } = db;
    const hidden = await store.create("people", minimal("people", { hidden: true }));
    const account = await store.accounts.create({
      googleSub: "g-own",
      email: "own@example.com",
      emailVerified: true,
    });
    const record = minimal("people", { name: "Own Example" });
    const options = { actor: "Own Example", actorPersonId: record.id, seesPerson: () => false };
    await expect(
      store.accounts.createProfile(account.id, { ...record, bigId: hidden.id }, options),
    ).rejects.toMatchObject({ code: "invalid_ref", details: { field: "bigId", ids: [hidden.id] } });
    const { person } = await store.accounts.createProfile(account.id, record, options);
    expect(person).toMatchObject({
      createdBy: "Own Example",
      createdByPersonId: record.id,
      updatedBy: "Own Example",
      updatedByPersonId: record.id,
    });
  });

  it("stamps a sign-in without bumping the version", async () => {
    const { store } = db;
    const account = await store.accounts.create(googleAccount());
    const touched = await store.accounts.touchLogin(account.id);
    expect(touched.lastLoginAt).toEqual(expect.any(String));
    expect(touched).toMatchObject({ version: 1, updatedAt: account.updatedAt });
    await expect(store.accounts.touchLogin(newId("people"))).rejects.toMatchObject({
      code: "not_found",
    });
  });

  it("marks a person claimed only while an active account links to them", async () => {
    const { store } = db;
    const person = await store.create("people", minimal("people"));
    const account = await store.accounts.create(googleAccount({ personId: person.id }));
    expect((await store.get("people", person.id)).claimed).toBe(false);

    await store.accounts.update(account.id, { status: "active" });
    expect((await store.get("people", person.id)).claimed).toBe(true);
    expect((await store.list("people"))[0].claimed).toBe(true);

    await store.accounts.update(account.id, { status: "disabled" });
    expect((await store.get("people", person.id)).claimed).toBe(false);
  });
});

describe("invites", () => {
  function inviteFields(overrides = {}) {
    return {
      tokenHash: tokenHash(),
      label: "Omicron class",
      pledgeClass: "Omicron",
      maxUses: 3,
      expiresAt: inDays(14),
      createdBy: "Admin",
      ...overrides,
    };
  }

  it("creates an invite that never shows its token hash", async () => {
    const { store } = db;
    const fields = inviteFields();
    const invite = await store.invites.create(fields);
    expect(invite).toMatchObject({
      label: "Omicron class",
      pledgeClass: "Omicron",
      personId: null,
      role: "member",
      maxUses: 3,
      uses: 0,
      createdBy: "Admin",
      revokedAt: null,
      valid: true,
    });
    expect(invite.id).toMatch(/^inv_[a-z0-9]{10}$/);
    expect(invite.expiresAt).toBe(fields.expiresAt.toISOString());
    expect(JSON.stringify(invite)).not.toContain(fields.tokenHash);
    expect(JSON.stringify(await store.invites.list())).not.toContain(fields.tokenHash);
    expect(await store.invites.findByTokenHash(fields.tokenHash)).toEqual(invite);
    expect(await store.invites.findByTokenHash(tokenHash())).toBeNull();
  });

  it("checks its fields", async () => {
    const { store } = db;
    const bad = [
      [{ tokenHash: "raw-token" }, { field: "tokenHash" }],
      [{ label: " " }, { field: "label" }],
      [{ maxUses: 0 }, { field: "maxUses" }],
      [{ maxUses: 501 }, { field: "maxUses" }],
      [{ expiresAt: "soon" }, { field: "expiresAt" }],
      [{ role: "owner" }, { field: "role" }],
      [{ token: "x" }, { fields: ["token"] }],
    ];
    for (const [fields, details] of bad) {
      await expect(store.invites.create(inviteFields(fields))).rejects.toMatchObject({
        code: "invalid",
        details,
      });
    }
    await expect(
      store.invites.create(inviteFields({ personId: newId("people") })),
    ).rejects.toMatchObject({ code: "invalid_ref", details: { field: "personId" } });
  });

  it("consumes up to maxUses, then refuses", async () => {
    const { store } = db;
    const person = await store.create("people", minimal("people"));
    const fields = inviteFields({ maxUses: 2, personId: person.id, role: "admin" });
    await store.invites.create(fields);
    const first = await store.invites.consume(fields.tokenHash);
    expect(first).toMatchObject({ uses: 1, valid: true, personId: person.id, role: "admin" });
    expect(await store.invites.consume(fields.tokenHash)).toMatchObject({ uses: 2, valid: false });
    expect(await store.invites.consume(fields.tokenHash)).toBeNull();
    expect(await store.invites.findByTokenHash(fields.tokenHash)).toMatchObject({
      uses: 2,
      valid: false,
    });
    expect(await store.invites.consume(tokenHash())).toBeNull();
  });

  it("refuses expired and revoked invites", async () => {
    const { store } = db;
    const expired = inviteFields({ expiresAt: inDays(-1) });
    await store.invites.create(expired);
    expect(await store.invites.consume(expired.tokenHash)).toBeNull();
    expect(await store.invites.findByTokenHash(expired.tokenHash)).toMatchObject({
      valid: false,
      uses: 0,
    });

    const revocable = inviteFields();
    const invite = await store.invites.create(revocable);
    const revoked = await store.invites.revoke(invite.id);
    expect(revoked).toMatchObject({ valid: false, revokedAt: expect.any(String) });
    expect(await store.invites.consume(revocable.tokenHash)).toBeNull();
    expect((await store.invites.revoke(invite.id)).revokedAt).toBe(revoked.revokedAt);
    await expect(store.invites.revoke("inv_missing000")).rejects.toMatchObject({
      code: "not_found",
    });
  });

  it("never over-consumes under concurrent use", async () => {
    const { store } = db;
    const fields = inviteFields({ maxUses: 3 });
    await store.invites.create(fields);
    const results = await Promise.all(
      Array.from({ length: 12 }, () => store.invites.consume(fields.tokenHash)),
    );
    const taken = results.filter(Boolean);
    expect(taken).toHaveLength(3);
    expect(taken.map((invite) => invite.uses).sort()).toEqual([1, 2, 3]);
    expect(await store.invites.findByTokenHash(fields.tokenHash)).toMatchObject({ uses: 3 });
  });

  it("keeps only a code's keyed hash, never the code, and none on an admin invite", async () => {
    const { store } = db;
    const code = "7KQ2-M9XD";
    const codeHash = inviteCodeHash("a-session-secret-for-store-tests-0123456789", code);
    const invite = await store.invites.create(inviteFields({ codeHash }));
    expect(invite).toMatchObject({ hasCode: true });
    expect(invite).not.toHaveProperty("codeHash");
    const { rows } = await db.sql.query("select * from invites where id = $1", [invite.id]);
    expect(rows[0].code_hash).toBe(codeHash);
    const row = JSON.stringify(rows[0]);
    for (const plain of [code, "7KQ2M9XD", "7kq2m9xd"]) expect(row).not.toContain(plain);

    const old = await store.invites.create(inviteFields());
    expect(old.hasCode).toBe(false);
    // The table refuses a code on an admin invite even past the store.
    await expect(
      db.sql.query("update invites set role = 'admin' where id = $1", [invite.id]),
    ).rejects.toMatchObject({ constraint: "invites_code_member_only" });
  });

  it("never over-consumes a code under concurrent use", async () => {
    const { store } = db;
    const fields = inviteFields({ maxUses: 2, codeHash: tokenHash() });
    await store.invites.create(fields);
    const results = await Promise.all(
      Array.from({ length: 8 }, () => store.invites.consumeByCode(fields.codeHash)),
    );
    expect(
      results
        .filter(Boolean)
        .map((invite) => invite.uses)
        .sort(),
    ).toEqual([1, 2]);
    expect(await store.invites.findByCodeHash(fields.codeHash)).toMatchObject({ uses: 2 });
  });

  it("lists newest first", async () => {
    const { store } = db;
    const older = await store.invites.create(inviteFields({ label: "Older" }));
    await db.sql.query("update invites set created_at = now() - interval '1 day' where id = $1", [
      older.id,
    ]);
    const newer = await store.invites.create(inviteFields({ label: "Newer" }));
    expect((await store.invites.list()).map((invite) => invite.id)).toEqual([newer.id, older.id]);
  });
});
