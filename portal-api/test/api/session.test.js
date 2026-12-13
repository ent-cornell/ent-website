import { describe, expect, it } from "vitest";
import { hashPassword, parsePasswordHash, verifyPassword } from "../../lib/auth/password.js";
import {
  SESSION_TTL,
  clearSessionCookie,
  createSessionPayload,
  issueSession,
  signSession,
  verifySession,
} from "../../lib/auth/session.js";
import { parseCookies, serializeCookie } from "../../lib/http/cookies.js";
import {
  ADMIN_PASSWORD,
  BROTHER_PASSWORD,
  SESSION_SECRET,
  TEST_SCRYPT,
  createTestApp,
} from "../helpers/app.js";

const NOW = new Date("2026-12-13T15:00:00.000Z");
const SECRET = "another-secret-for-session-tests-0123456789";
const later = (seconds) => new Date(NOW.getTime() + seconds * 1000);

describe("password hashes", () => {
  it("verify the password they were made from, and nothing else", async () => {
    const hash = await hashPassword("correct horse battery", TEST_SCRYPT);
    expect(hash).toMatch(/^scrypt:1024:8:1:[A-Za-z0-9_-]+:[A-Za-z0-9_-]{43}$/);
    expect(await verifyPassword("correct horse battery", hash)).toBe(true);
    expect(await verifyPassword("correct horse battery ", hash)).toBe(false);
    expect(await verifyPassword("Correct horse battery", hash)).toBe(false);
  });

  it("use a new salt every time", async () => {
    const first = await hashPassword("same password", TEST_SCRYPT);
    const second = await hashPassword("same password", TEST_SCRYPT);
    expect(first).not.toBe(second);
  });

  it("default to N=2^15, r=8, p=1", async () => {
    const hash = await hashPassword("default parameters");
    expect(hash.startsWith("scrypt:32768:8:1:")).toBe(true);
    expect(await verifyPassword("default parameters", hash)).toBe(true);
  });

  it("normalize to NFKC, so composed and decomposed accents match", async () => {
    const hash = await hashPassword("café-pass", TEST_SCRYPT);
    expect(await verifyPassword("café-pass", hash)).toBe(true);
  });

  it("refuse malformed or unsafe hashes instead of throwing", async () => {
    const good = await hashPassword("pw", TEST_SCRYPT);
    const [, , r, p, salt, key] = good.split(":");
    const bad = [
      "",
      "plain-text-password",
      `bcrypt:1024:${r}:${p}:${salt}:${key}`,
      `scrypt:1000:${r}:${p}:${salt}:${key}`,
      `scrypt:${2 ** 21}:${r}:${p}:${salt}:${key}`,
      `scrypt:1024:${r}:${p}:${salt}:${key.slice(0, 20)}`,
      `scrypt:1024:${r}:${p}:${salt}:${key}:extra`,
      `scrypt:1024:${r}:${p}:sa+lt:${key}`,
    ];
    for (const stored of bad) {
      expect(parsePasswordHash(stored)).toBeNull();
      expect(await verifyPassword("pw", stored)).toBe(false);
    }
    expect(await verifyPassword(undefined, good)).toBe(false);
  });
});

describe("session tokens", () => {
  const payload = (kind = "password", extra = {}) =>
    createSessionPayload({ kind, epoch: 0, now: NOW, ...extra });

  it("round-trip with the payload SPEC v2 describes", () => {
    const account = payload("account", { accountId: "a_0123456789", inviteId: "inv_abcdefghij" });
    expect(account).toEqual({
      v: 1,
      kind: "account",
      accountId: "a_0123456789",
      inv: "inv_abcdefghij",
      epoch: 0,
      iat: NOW.getTime() / 1000,
      exp: NOW.getTime() / 1000 + SESSION_TTL.account,
    });
    const check = verifySession(signSession(account, SECRET), SECRET, { now: NOW, epoch: 0 });
    expect(check).toEqual({ valid: true, payload: account });
  });

  it("expire after 30 days, or 12 hours for the admin password", () => {
    const token = signSession(payload("password"), SECRET);
    const admin = signSession(payload("admin"), SECRET);
    expect(verifySession(token, SECRET, { now: later(30 * 86400 - 1), epoch: 0 }).valid).toBe(true);
    expect(verifySession(token, SECRET, { now: later(30 * 86400), epoch: 0 })).toEqual({
      valid: false,
      reason: "expired",
    });
    expect(verifySession(admin, SECRET, { now: later(12 * 3600 - 1), epoch: 0 }).valid).toBe(true);
    expect(verifySession(admin, SECRET, { now: later(12 * 3600), epoch: 0 }).valid).toBe(false);
  });

  it("are refused after the epoch changes", () => {
    const token = signSession(payload(), SECRET);
    expect(verifySession(token, SECRET, { now: NOW, epoch: 1 })).toEqual({
      valid: false,
      reason: "epoch",
    });
  });

  it("are refused when tampered with or signed with another secret", () => {
    const token = signSession(payload(), SECRET);
    const [body, signature] = token.split(".");
    const forged = Buffer.from(JSON.stringify({ ...payload(), kind: "admin" })).toString(
      "base64url",
    );
    const flipped = signature.at(-1) === "A" ? "B" : "A";
    expect(verifySession(`${forged}.${signature}`, SECRET, { now: NOW, epoch: 0 }).reason).toBe(
      "signature",
    );
    expect(
      verifySession(`${body}.${signature.slice(0, -1)}${flipped}`, SECRET, { now: NOW, epoch: 0 })
        .reason,
    ).toBe("signature");
    expect(verifySession(token, "x".repeat(40), { now: NOW, epoch: 0 }).reason).toBe("signature");
  });

  it("are refused when malformed, even with a valid signature", () => {
    const signed = (value) => signSession(value, SECRET);
    const cases = [
      "",
      "no-dot",
      "a.b.c",
      `${"x".repeat(1100)}.y`,
      signed({ ...payload(), v: 2 }),
      signed({ ...payload(), kind: "root" }),
      signed({ ...payload(), epoch: -1 }),
      signed({ ...payload("account", { accountId: "../etc" }) }),
      signed({ ...payload("password"), accountId: "a_0123456789" }),
      signed({ ...payload(), inv: "nope" }),
    ];
    for (const token of cases) {
      expect(verifySession(token, SECRET, { now: NOW, epoch: 0 }).valid).toBe(false);
    }
  });

  it("are refused when issued in the future or for longer than their kind allows", () => {
    const future = signSession(payload("password", { now: later(3600) }), SECRET);
    expect(verifySession(future, SECRET, { now: NOW, epoch: 0 }).reason).toBe("expired");
    const stretched = signSession(
      { ...payload("admin"), exp: NOW.getTime() / 1000 + 86400 },
      SECRET,
    );
    expect(verifySession(stretched, SECRET, { now: NOW, epoch: 0 }).reason).toBe("expired");
  });
});

describe("session cookies", () => {
  it("are HttpOnly, Secure, SameSite=Strict and scoped to /api/portal", () => {
    const { cookie } = issueSession({
      kind: "password",
      epoch: 0,
      now: NOW,
      secret: SECRET,
      secure: true,
    });
    expect(cookie).toMatch(
      /^ent_portal=[\w-]+\.[\w-]+; Path=\/api\/portal; Max-Age=2592000; HttpOnly; Secure; SameSite=Strict$/,
    );
    const admin = issueSession({ kind: "admin", epoch: 0, now: NOW, secret: SECRET, secure: true });
    expect(admin.cookie).toContain("Max-Age=43200");
  });

  it("drop Secure only when asked (plain-http localhost)", () => {
    const { cookie } = issueSession({
      kind: "password",
      epoch: 0,
      now: NOW,
      secret: SECRET,
      secure: false,
    });
    expect(cookie).not.toContain("Secure");
    expect(clearSessionCookie({ secure: true })).toBe(
      "ent_portal=; Path=/api/portal; Max-Age=0; HttpOnly; Secure; SameSite=Strict",
    );
  });

  it("parse with the first cookie of a name winning", () => {
    const cookies = parseCookies("a=1; ent_portal=first; ent_portal=second; broken; =x");
    expect(cookies.get("ent_portal")).toBe("first");
    expect(cookies.get("a")).toBe("1");
    expect(cookies.size).toBe(2);
    expect(serializeCookie("n", "v", { httpOnly: false, secure: false, sameSite: null })).toBe(
      "n=v; Path=/",
    );
  });
});

describe("password sign-in", () => {
  it("issues a read-only brother session", async () => {
    const app = await createTestApp();
    const result = await app.call("POST", "auth/login", { body: { password: BROTHER_PASSWORD } });
    expect(result.status).toBe(200);
    expect(result.json).toMatchObject({
      authenticated: true,
      kind: "password",
      role: "reader",
      status: "active",
      account: null,
      person: null,
    });
    const session = await app.call("GET", "auth/session", { cookie: result.cookie });
    expect(session.json.kind).toBe("password");
  });

  it("issues a 12-hour admin session for the admin password", async () => {
    const app = await createTestApp();
    const result = await app.call("POST", "auth/login", { body: { password: ADMIN_PASSWORD } });
    expect(result.json).toMatchObject({ kind: "admin", role: "admin" });
    expect(result.headers.getSetCookie()[0]).toContain("Max-Age=43200");
  });

  it("refuses a wrong password with 401 bad_password", async () => {
    const app = await createTestApp();
    const result = await app.call("POST", "auth/login", { body: { password: "wrong password" } });
    expect(result.status).toBe(401);
    expect(result.json.error.code).toBe("bad_password");
    expect(result.cookie).toBeNull();
  });

  it("prefers the hash saved from the admin page over the environment", async () => {
    const app = await createTestApp();
    await app.store.settings.set({ passwordHash: await hashPassword("rotated pass", TEST_SCRYPT) });
    expect(
      (await app.call("POST", "auth/login", { body: { password: "rotated pass" } })).status,
    ).toBe(200);
    const old = await app.call("POST", "auth/login", { body: { password: BROTHER_PASSWORD } });
    expect(old.status).toBe(401);
  });

  it("signs out with a cookie that expires at once", async () => {
    const app = await createTestApp();
    const cookie = await app.login(BROTHER_PASSWORD);
    const result = await app.call("POST", "auth/logout", { cookie });
    expect(result.json.authenticated).toBe(false);
    expect(result.headers.getSetCookie()[0]).toContain("Max-Age=0");
  });

  it("treats a bad cookie as signed out and clears it", async () => {
    const app = await createTestApp();
    const result = await app.call("GET", "auth/session", { cookie: "ent_portal=forged.token" });
    expect(result.status).toBe(200);
    expect(result.json).toMatchObject({ authenticated: false, kind: null });
    expect(result.headers.getSetCookie()[0]).toMatch(/^ent_portal=; .*Max-Age=0/);
    const people = await app.call("GET", "people", { cookie: "ent_portal=forged.token" });
    expect(people.status).toBe(401);
    expect(people.json.error.code).toBe("unauthenticated");
    expect(people.headers.getSetCookie()[0]).toContain("Max-Age=0");
  });

  it("uses Secure cookies except on plain-http localhost", async () => {
    const app = await createTestApp();
    const body = { password: BROTHER_PASSWORD };
    const local = await app.call("POST", "auth/login", {
      body,
      url: "http://localhost:3001/api/portal/auth/login",
    });
    expect(local.headers.getSetCookie()[0]).not.toContain("Secure");
    const remote = await app.call("POST", "auth/login", { body });
    expect(remote.headers.getSetCookie()[0]).toContain("Secure");
  });

  it("signs sessions with the configured secret", async () => {
    const app = await createTestApp();
    const cookie = await app.login(BROTHER_PASSWORD);
    const token = cookie.slice("ent_portal=".length);
    expect(verifySession(token, SESSION_SECRET, { now: app.now(), epoch: 0 }).valid).toBe(true);
  });
});

describe("rate limits", () => {
  it("answer 429 with Retry-After after 10 bad passwords from one address", async () => {
    const app = await createTestApp();
    const headers = { "X-Real-IP": "203.0.113.7" };
    for (let attempt = 0; attempt < 10; attempt += 1) {
      const result = await app.call("POST", "auth/login", { headers, body: { password: "nope" } });
      expect(result.status).toBe(401);
    }
    const blocked = await app.call("POST", "auth/login", {
      headers,
      body: { password: BROTHER_PASSWORD },
    });
    expect(blocked.status).toBe(429);
    expect(blocked.json.error.code).toBe("rate_limited");
    expect(Number(blocked.headers.get("retry-after"))).toBeGreaterThan(0);
    expect(Number(blocked.headers.get("retry-after"))).toBeLessThanOrEqual(900);

    const elsewhere = await app.call("POST", "auth/login", {
      headers: { "X-Real-IP": "198.51.100.1" },
      body: { password: BROTHER_PASSWORD },
    });
    expect(elsewhere.status).toBe(200);

    app.advance(901);
    const afterWindow = await app.call("POST", "auth/login", {
      headers,
      body: { password: BROTHER_PASSWORD },
    });
    expect(afterWindow.status).toBe(200);
  });

  it("never let a correct password erase earlier failures", async () => {
    const app = await createTestApp();
    const headers = { "X-Real-IP": "203.0.113.8" };
    for (let attempt = 0; attempt < 5; attempt += 1) {
      await app.call("POST", "auth/login", { headers, body: { password: "admin guess" } });
    }
    await app.call("POST", "auth/login", { headers, body: { password: BROTHER_PASSWORD } });
    const statuses = [];
    for (let attempt = 0; attempt < 6; attempt += 1) {
      const result = await app.call("POST", "auth/login", { headers, body: { password: "guess" } });
      statuses.push(result.status);
    }
    expect(statuses.slice(0, 4)).toEqual([401, 401, 401, 401]);
    expect(statuses.at(-1)).toBe(429);
  });

  it("don't count a brother's successful first sign-in", async () => {
    const app = await createTestApp();
    const headers = { "X-Real-IP": "203.0.113.9" };
    for (let brother = 0; brother < 25; brother += 1) {
      const result = await app.call("POST", "auth/login", {
        headers,
        body: { password: BROTHER_PASSWORD },
      });
      expect(result.status).toBe(200);
    }
  });

  it("cap failed logins across all addresses at 300 per 15 minutes", async () => {
    const app = await createTestApp();
    for (let attempt = 0; attempt < 300; attempt += 1) {
      await app.store.rateLimit.hit("login:global", { windowSeconds: 900, max: 300 });
    }
    const result = await app.call("POST", "auth/login", {
      headers: { "X-Real-IP": "192.0.2.50" },
      body: { password: BROTHER_PASSWORD },
    });
    expect(result.status).toBe(429);
  });

  it("limit invite checks to 30 per 15 minutes per address", async () => {
    const app = await createTestApp();
    const headers = { "X-Real-IP": "192.0.2.60" };
    for (let attempt = 0; attempt < 30; attempt += 1) {
      const result = await app.call("GET", "auth/invite?token=nothing-like-a-real-token", {
        headers,
      });
      expect(result.json.valid).toBe(false);
    }
    const blocked = await app.call("GET", "auth/invite?token=x", { headers });
    expect(blocked.status).toBe(429);
    expect(blocked.headers.get("retry-after")).not.toBeNull();
  });
});
