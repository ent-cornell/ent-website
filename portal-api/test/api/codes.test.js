// Invite codes: every member invite gets a short code that a pending Google account can type
// (POST /auth/code) to get in without an admin. All names and addresses here are made up.
import { describe, expect, it } from "vitest";
import { inviteCodeHash, newInviteCode, normalizeInviteCode } from "../../lib/auth/inviteCode.js";
import { ADMIN_PASSWORD, BROTHER_PASSWORD, SESSION_SECRET, createTestApp } from "../helpers/app.js";

const WRONG = "That code doesn't work. Check it with whoever sent it.";
const SHAPE = /^[0-9A-HJKMNP-TV-Z]{4}-[0-9A-HJKMNP-TV-Z]{4}$/;
const DAY = 86_400;

// An app with an admin, and a helper that makes invites through the API as that admin.
async function codeApp() {
  const app = await createTestApp();
  const admin = await app.adminAccount({ person: { name: "Chapter Admin" } });
  const makeInvite = async (body = {}) => {
    const result = await app.call("POST", "admin/invites", {
      cookie: admin.cookie,
      body: { label: "Xi class", pledgeClass: "Xi", maxUses: 3, ...body },
    });
    expect(result.status).toBe(201);
    return result.json;
  };
  // A pending Google account, as a stranger's first sign-in leaves it, and its cookie.
  const pending = async (fields = {}) => {
    const account = await app.addAccount({ status: "pending", verifiedVia: null, ...fields });
    return { account, cookie: await app.sessionCookie({ accountId: account.id }) };
  };
  const redeem = (cookie, code, headers = {}) =>
    app.call("POST", "auth/code", { cookie, body: { code }, headers });
  return { app, admin, makeInvite, pending, redeem };
}

function expectWrong(result) {
  expect(result.status).toBe(400);
  expect(result.json.error).toEqual({
    code: "invalid",
    message: WRONG,
    fields: { code: "doesn't work" },
  });
  expect(result.cookie).toBeNull();
}

describe("invite codes", () => {
  it("are 8 characters of Crockford's base32, shown as XXXX-XXXX", () => {
    const seen = new Set();
    for (let draw = 0; draw < 2000; draw += 1) {
      const code = newInviteCode();
      expect(code).toMatch(SHAPE);
      for (const letter of code) seen.add(letter);
    }
    for (const letter of "ILOU") expect(seen.has(letter)).toBe(false);
    expect(seen.size).toBe(33); // the 32 characters and the hyphen
  });

  it("match without regard to case, hyphens or spaces, reading look-alikes as digits", () => {
    expect(normalizeInviteCode("7KQ2-M9XD")).toBe("7KQ2M9XD");
    expect(normalizeInviteCode(" 7kq2 m9xd ")).toBe("7KQ2M9XD");
    expect(normalizeInviteCode("7-k-q-2-m-9-x-d")).toBe("7KQ2M9XD");
    expect(normalizeInviteCode("7kq2–m9xd")).toBe("7KQ2M9XD");
    expect(normalizeInviteCode("O1IL-oil0")).toBe("01110110");
    // Full-width characters from an Asian-language keyboard, a long mark typed as a hyphen, and
    // the invisible characters copy-paste can bring along.
    expect(normalizeInviteCode("７ＫＱ２－Ｍ９ＸＤ")).toBe("7KQ2M9XD");
    expect(normalizeInviteCode("7kq2ーm9xd")).toBe("7KQ2M9XD");
    expect(normalizeInviteCode("7kq2ｰm9xd")).toBe("7KQ2M9XD");
    expect(normalizeInviteCode("7KQ2\u200B-M9XD\uFEFF")).toBe("7KQ2M9XD");
    expect(normalizeInviteCode("7KQ2\u00ADM9\u200C\u200DXD\u2060")).toBe("7KQ2M9XD");
    // Letters that only turn into a code's characters when upper-cased are not one.
    expect(normalizeInviteCode("7kq2-m9xı")).toBeNull();
    for (const bad of ["7KQ2-M9X", "7KQ2-M9XDA", "7KQ2-M9XU", "7KQ2_M9XD", "", null, 12345678]) {
      expect(normalizeInviteCode(bad)).toBeNull();
    }
    expect(normalizeInviteCode("7".repeat(41))).toBeNull();
  });

  it("are stored as an HMAC keyed with the session secret, the same for every way of typing", () => {
    const hash = inviteCodeHash(SESSION_SECRET, "7KQ2-M9XD");
    expect(hash).toMatch(/^[0-9a-f]{64}$/);
    expect(inviteCodeHash(SESSION_SECRET, "7kq2 m9xd")).toBe(hash);
    expect(inviteCodeHash("another-secret-of-enough-length-0123456789", "7KQ2-M9XD")).not.toBe(
      hash,
    );
    expect(() => inviteCodeHash(SESSION_SECRET, "nope")).toThrow("not an invite code");
  });
});

describe("making invites", () => {
  it("gives a member invite a code shown once, and keeps only its hash", async () => {
    const { app, makeInvite } = await codeApp();
    const made = await makeInvite();
    expect(made.code).toMatch(SHAPE);
    expect(made.invite).toMatchObject({ hasCode: true, role: "member", valid: true });
    expect(made.invite).not.toHaveProperty("codeHash");

    const { cookie } = await app.adminAccount();
    const list = await app.call("GET", "admin/invites", { cookie });
    const plain = normalizeInviteCode(made.code);
    const hash = inviteCodeHash(SESSION_SECRET, made.code);
    const text = JSON.stringify(list.json);
    for (const secret of [made.code, plain, hash]) expect(text).not.toContain(secret);
    expect(list.json.invites[0]).toMatchObject({ hasCode: true });
    // The store finds the invite by the keyed hash (test/store has the columns themselves).
    expect(await app.store.invites.findByCodeHash(hash)).toMatchObject({ id: made.invite.id });
    // The audit entry names the invite, never the code.
    const audit = JSON.stringify(await app.store.audit.list());
    expect(audit).not.toContain(plain);
  });

  it("gives an admin invite no code", async () => {
    const { app, makeInvite } = await codeApp();
    const person = await app.addPerson({ name: "Next Admin" });
    const made = await makeInvite({ role: "admin", personId: person.id, maxUses: 1 });
    expect(made.code).toBeNull();
    expect(made.invite.hasCode).toBe(false);
  });

  it("draws a new code when one is already taken", async () => {
    const { app, makeInvite } = await codeApp();
    const create = app.store.invites.create;
    let calls = 0;
    app.store.invites.create = async (fields) => {
      calls += 1;
      if (calls === 1) {
        const error = new Error("taken");
        Object.assign(error, { name: "StoreError", code: "conflict" });
        error.details = { field: "codeHash" };
        throw error;
      }
      return create(fields);
    };
    const made = await makeInvite();
    expect(calls).toBe(2);
    expect(made.code).toMatch(SHAPE);
  });
});

describe("POST /auth/code", () => {
  it("lets a pending account in at once, as the invite's link would", async () => {
    const { app, makeInvite, pending, redeem } = await codeApp();
    const made = await makeInvite({ pledgeClass: "Omicron" });
    const { account, cookie } = await pending();

    const result = await redeem(cookie, made.code.toLowerCase().replace("-", " "));
    expect(result.status).toBe(200);
    expect(result.json).toMatchObject({
      authenticated: true,
      kind: "account",
      role: "member",
      status: "active",
      decision: "invite",
      account: { id: account.id, verifiedVia: "invite", personId: null },
      person: null,
    });
    expect(result.cookie).toMatch(/^ent_portal=/);
    const [invite] = (await app.store.invites.list()).filter((i) => i.id === made.invite.id);
    expect(invite.uses).toBe(1);

    // The new session reads the portal and starts a profile in the invite's pledge class.
    const boot = await app.call("GET", "bootstrap", { cookie: result.cookie });
    expect(boot.status).toBe(200);
    const profile = await app.call("POST", "me/profile", {
      cookie: result.cookie,
      body: { name: "Code Member" },
    });
    expect(profile.status).toBe(201);
    expect(profile.json.person).toMatchObject({ pledgeClass: "Omicron", status: "new_member" });
  });

  it("keeps the invite's class for the site's full form and for a later sign-in", async () => {
    const { app, makeInvite, pending, redeem } = await codeApp();
    const made = await makeInvite({ pledgeClass: "Omicron" });
    const { account, cookie } = await pending();
    const result = await redeem(cookie, made.code);
    expect(result.status).toBe(200);

    // GET /me tells the site the class, so its form starts with it.
    const me = await app.call("GET", "me", { cookie: result.cookie });
    expect(me.json.account.invitePledgeClass).toBe("Omicron");

    // A new session without the invite, as signing in again gives.
    const later = await app.sessionCookie({ accountId: account.id });
    const form = {
      name: "Code Member",
      status: "new_member",
      pledgeClass: "",
      gradYear: null,
      majors: "",
      hobbies: "",
    };
    const profile = await app.call("POST", "me/profile", { cookie: later, body: form });
    expect(profile.status).toBe(201);
    expect(profile.json.person).toMatchObject({ pledgeClass: "Omicron", status: "new_member" });
  });

  it("links the invite's person when it names a free one", async () => {
    const { app, makeInvite, pending, redeem } = await codeApp();
    const person = await app.addPerson({ name: "Named Brother" });
    const made = await makeInvite({ personId: person.id, maxUses: 1 });
    const { cookie } = await pending();
    const result = await redeem(cookie, made.code);
    expect(result.json).toMatchObject({
      status: "active",
      account: { personId: person.id },
      person: { id: person.id, name: "Named Brother" },
    });
  });

  it("turns away the code of an invite whose person another account holds, taking no use", async () => {
    const { app, makeInvite, pending, redeem } = await codeApp();
    const person = await app.addPerson();
    await app.addAccount({ personId: person.id });
    const made = await makeInvite({ personId: person.id, maxUses: 1 });
    const stranger = await pending();
    expectWrong(await redeem(stranger.cookie, made.code));
    expect(await app.store.accounts.get(stranger.account.id)).toMatchObject({
      status: "pending",
      personId: null,
    });
    const [stored] = await app.store.invites.list();
    expect(stored).toMatchObject({ id: made.invite.id, uses: 0, valid: true });
    const [entry] = await app.store.audit.list();
    expect(entry).toMatchObject({
      action: "auth.code",
      details: { result: "failed", reason: "person_taken" },
    });
  });

  it("answers 401 when the account is gone by the time the code is checked", async () => {
    const { app, makeInvite, pending, redeem } = await codeApp();
    const made = await makeInvite();
    const gone = await pending();
    const redeemCode = app.store.invites.redeemCode;
    app.store.invites.redeemCode = async (hash) => redeemCode(hash, "a_gone000000");
    const result = await redeem(gone.cookie, made.code);
    expect(result.status).toBe(401);
    expect(result.json.error.code).toBe("unauthenticated");
    const [stored] = await app.store.invites.list();
    expect(stored.uses).toBe(0);
  });

  it("counts uses, and turns away the one past the limit", async () => {
    const { app, makeInvite, pending, redeem } = await codeApp();
    const made = await makeInvite({ maxUses: 2 });
    for (let n = 0; n < 2; n += 1) {
      expect((await redeem((await pending()).cookie, made.code)).status).toBe(200);
    }
    const late = await pending();
    expectWrong(await redeem(late.cookie, made.code));
    expect((await app.store.accounts.get(late.account.id)).status).toBe("pending");
    expect((await app.store.invites.list()).find((i) => i.id === made.invite.id).uses).toBe(2);
  });

  it("shares the invite's uses with its link", async () => {
    const { app, makeInvite, pending, redeem } = await codeApp();
    const made = await makeInvite({ maxUses: 1 });
    const credential = await app.google.tokenFor({ sub: "g-link", email: "link@example.com" });
    const linked = await app.call("POST", "auth/google", {
      body: { credential, invite: made.token },
    });
    expect(linked.json.status).toBe("active");
    expectWrong(await redeem((await pending()).cookie, made.code));
  });

  it("answers every code that doesn't work the same way", async () => {
    const { app, makeInvite, pending, redeem } = await codeApp();
    const expired = await makeInvite({ expiresInDays: 1 });
    const revoked = await makeInvite();
    await app.call("POST", `admin/invites/${revoked.invite.id}/revoke`, {
      cookie: (await app.adminAccount()).cookie,
    });
    app.advance(DAY + 1);
    const unknown = newInviteCode();
    for (const code of [expired.code, revoked.code, unknown, "nope", "7KQ2-M9XU"]) {
      const { account, cookie } = await pending();
      expectWrong(await redeem(cookie, code));
      expect((await app.store.accounts.get(account.id)).status).toBe("pending");
    }
    const reasons = (await app.store.audit.list())
      .filter((entry) => entry.action === "auth.code")
      .map((entry) => entry.details);
    expect(reasons.reverse()).toEqual([
      { result: "failed", reason: "expired" },
      { result: "failed", reason: "revoked" },
      { result: "failed", reason: "unknown" },
      { result: "failed", reason: "malformed" },
      { result: "failed", reason: "malformed" },
    ]);
  });

  it("is only for a pending Google account", async () => {
    const { app, makeInvite, redeem } = await codeApp();
    const made = await makeInvite({ maxUses: 10 });

    const signedOut = await redeem(undefined, made.code);
    expect(signedOut.status).toBe(401);
    const brother = await redeem(await app.login(BROTHER_PASSWORD), made.code);
    expect(brother.status).toBe(403);
    expect(brother.json.error.code).toBe("sign_in_required");
    const adminPassword = await redeem(await app.login(ADMIN_PASSWORD), made.code);
    expect(adminPassword.status).toBe(403);
    expect(adminPassword.json.error.code).toBe("forbidden");
    const active = await app.member();
    const already = await redeem(active.cookie, made.code);
    expect(already.status).toBe(409);
    const disabled = await app.addAccount({ status: "disabled" });
    const off = await redeem(await app.sessionCookie({ accountId: disabled.id }), made.code);
    expect(off.status).toBe(401);
    expect((await app.store.accounts.get(disabled.id)).status).toBe("disabled");

    expect((await app.store.invites.list()).find((i) => i.id === made.invite.id).uses).toBe(0);
  });

  it("needs the portal header and an allowed origin, and a code in the body", async () => {
    const { app, makeInvite, pending } = await codeApp();
    const made = await makeInvite();
    const { cookie } = await pending();
    const noHeader = await app.call("POST", "auth/code", {
      cookie,
      body: { code: made.code },
      headers: { "X-ENT-Portal": null },
    });
    expect(noHeader.status).toBe(403);
    const elsewhere = await app.call("POST", "auth/code", {
      cookie,
      body: { code: made.code },
      headers: { Origin: "https://evil.example" },
    });
    expect(elsewhere.status).toBe(403);
    const empty = await app.call("POST", "auth/code", { cookie, body: {} });
    expect(empty.status).toBe(400);
    expect(empty.json.error.fields).toEqual({ code: expect.any(String) });
    expect((await app.store.invites.list())[0].uses).toBe(0);
  });

  it("allows 5 tries per account in 15 minutes, right or wrong", async () => {
    const { app, makeInvite, pending, redeem } = await codeApp();
    const made = await makeInvite();
    const { cookie } = await pending();
    for (let n = 0; n < 5; n += 1) expectWrong(await redeem(cookie, newInviteCode()));
    const blocked = await redeem(cookie, made.code);
    expect(blocked.status).toBe(429);
    expect(Number(blocked.headers.get("Retry-After"))).toBeGreaterThan(0);
    app.advance(15 * 60);
    expect((await redeem(cookie, made.code)).status).toBe(200);
  });

  it("allows 20 failures per address an hour, while codes that work don't count", async () => {
    const { app, makeInvite, pending, redeem } = await codeApp();
    const made = await makeInvite({ maxUses: 30 });
    const here = { "X-Real-IP": "203.0.113.9" };
    for (let n = 0; n < 10; n += 1) {
      expect((await redeem((await pending()).cookie, made.code, here)).status).toBe(200);
    }
    for (let n = 0; n < 4; n += 1) {
      const { cookie } = await pending();
      for (let t = 0; t < 5; t += 1) expectWrong(await redeem(cookie, newInviteCode(), here));
    }
    const fresh = await pending();
    expect((await redeem(fresh.cookie, made.code, here)).status).toBe(429);
    const elsewhere = await redeem(fresh.cookie, made.code, { "X-Real-IP": "198.51.100.4" });
    expect(elsewhere.status).toBe(200);
    app.advance(60 * 60);
    expect((await redeem((await pending()).cookie, made.code, here)).status).toBe(200);
  });

  it("takes one use when one account sends its code several times at once", async () => {
    const { app, makeInvite, pending, redeem } = await codeApp();
    const made = await makeInvite({ maxUses: 3 });
    const { account, cookie } = await pending();
    const results = await Promise.all(Array.from({ length: 5 }, () => redeem(cookie, made.code)));
    const statuses = results.map((result) => result.status).sort();
    expect(statuses).toEqual([200, 409, 409, 409, 409]);
    expect((await app.store.invites.list()).find((i) => i.id === made.invite.id).uses).toBe(1);
    expect((await app.store.accounts.get(account.id)).status).toBe("active");
    const redeemed = (await app.store.audit.list()).filter(
      (entry) => entry.action === "auth.code" && entry.details.result === "redeemed",
    );
    expect(redeemed).toHaveLength(1);
  });

  it("doesn't spend a second person's code on an account that is already getting in", async () => {
    const { app, makeInvite, pending, redeem } = await codeApp();
    const first = await app.addPerson({ name: "First Brother" });
    const second = await app.addPerson({ name: "Second Brother" });
    const one = await makeInvite({ personId: first.id, maxUses: 1 });
    const two = await makeInvite({ personId: second.id, maxUses: 1 });
    const { cookie } = await pending();
    const results = await Promise.all([redeem(cookie, one.code), redeem(cookie, two.code)]);
    expect(results.map((result) => result.status).sort()).toEqual([200, 409]);
    const uses = (await app.store.invites.list()).map((invite) => invite.uses);
    expect(uses.reduce((sum, n) => sum + n, 0)).toBe(1);
  });

  it("doesn't let in an account an admin disables while its code is checked", async () => {
    const { app, makeInvite, pending, redeem } = await codeApp();
    const made = await makeInvite({ maxUses: 1 });
    const { account, cookie } = await pending();
    // The admin's change lands after the session was read and before the use is taken.
    const consume = app.store.invites.redeemCode;
    app.store.invites.redeemCode = async (...args) => {
      await app.store.accounts.update(account.id, { status: "disabled" });
      return consume(...args);
    };
    const result = await redeem(cookie, made.code);
    app.store.invites.redeemCode = consume;
    expect(result.status).toBe(403);
    expect(result.json.error.code).toBe("account_disabled");
    expect(result.cookie).toBeNull();
    expect((await app.store.accounts.get(account.id)).status).toBe("disabled");
    expect((await app.store.invites.list()).find((i) => i.id === made.invite.id).uses).toBe(0);
  });

  it("doesn't count an account's refused tries against its address", async () => {
    const { makeInvite, pending, redeem } = await codeApp();
    const made = await makeInvite();
    const here = { "X-Real-IP": "203.0.113.20" };
    const guesser = await pending();
    const tries = [];
    for (let n = 0; n < 25; n += 1) tries.push(await redeem(guesser.cookie, newInviteCode(), here));
    expect(tries.filter((result) => result.status === 400)).toHaveLength(5);
    expect(tries.filter((result) => result.status === 429)).toHaveLength(20);
    const neighbor = await pending();
    expect((await redeem(neighbor.cookie, made.code, here)).status).toBe(200);
  });

  it("audits each redemption without the code", async () => {
    const { app, makeInvite, pending, redeem } = await codeApp();
    const person = await app.addPerson({ name: "Audited Brother" });
    const made = await makeInvite({ personId: person.id, maxUses: 1 });
    const { account, cookie } = await pending();
    await redeem(cookie, made.code);
    const [entry] = await app.store.audit.list({ limit: 1 });
    expect(entry).toMatchObject({
      action: "auth.code",
      accountId: account.id,
      details: { result: "redeemed", inviteId: made.invite.id, personId: person.id },
    });
    const text = JSON.stringify(await app.store.audit.list());
    expect(text).not.toContain(made.code);
    expect(text).not.toContain(normalizeInviteCode(made.code));
    expect(text).not.toContain(inviteCodeHash(SESSION_SECRET, made.code));
  });
});
