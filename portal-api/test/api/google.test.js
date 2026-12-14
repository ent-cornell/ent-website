import { createSecretKey } from "node:crypto";
import { SignJWT, UnsecuredJWT } from "jose";
import { describe, expect, it } from "vitest";
import { GoogleTokenError, verifyGoogleIdToken } from "../../lib/auth/google.js";
import { newInviteToken, sha256Hex } from "../../lib/ids.js";
import { GOOGLE_CLIENT_ID, createTestApp } from "../helpers/app.js";
import { TEST_ISSUER, createGoogle } from "../helpers/google.js";

const NOW = new Date("2026-12-13T15:00:00.000Z");
const seconds = Math.floor(NOW.getTime() / 1000);
const claims = { sub: "1001", email: "Brother@Example.com", name: " A Brother " };

async function setup() {
  const google = await createGoogle({ audience: GOOGLE_CLIENT_ID, now: () => NOW });
  const verify = (token, options = {}) =>
    verifyGoogleIdToken(token, {
      audience: GOOGLE_CLIENT_ID,
      jwks: google.jwks,
      issuer: google.issuer,
      currentDate: NOW,
      ...options,
    });
  return { google, verify };
}

async function rejection(promise) {
  const error = await promise.then(
    () => null,
    (caught) => caught,
  );
  expect(error).toBeInstanceOf(GoogleTokenError);
  return error.reason;
}

describe("verifyGoogleIdToken", () => {
  it("accepts a good token and returns the identity", async () => {
    const { google, verify } = await setup();
    const identity = await verify(
      await google.idToken({ ...claims, picture: "https://lh3.example/p" }),
    );
    expect(identity).toEqual({
      sub: "1001",
      email: "brother@example.com",
      name: "A Brother",
      picture: "https://lh3.example/p",
    });
  });

  it("accepts both of Google's issuer spellings", async () => {
    const { google, verify } = await setup();
    const token = await google.idToken(claims, { issuer: "accounts.google.com" });
    expect((await verify(token)).sub).toBe("1001");
  });

  it("drops a picture that isn't an https link", async () => {
    const { google, verify } = await setup();
    const identity = await verify(
      await google.idToken({ ...claims, picture: "javascript:alert(1)" }),
    );
    expect(identity.picture).toBeNull();
  });

  it("rejects another audience", async () => {
    const { google, verify } = await setup();
    const token = await google.idToken(claims, {
      audience: "someone-else.apps.googleusercontent.com",
    });
    expect(await rejection(verify(token))).toBe("ERR_JWT_CLAIM_VALIDATION_FAILED");
  });

  it("rejects another issuer", async () => {
    const { google, verify } = await setup();
    const token = await google.idToken(claims, { issuer: "https://evil.example" });
    expect(await rejection(verify(token))).toBe("ERR_JWT_CLAIM_VALIDATION_FAILED");
  });

  it("rejects an expired token, allowing 60 seconds of clock skew", async () => {
    const { google, verify } = await setup();
    const skewed = await google.idToken(claims, { issuedAt: seconds - 3630, lifetime: 3600 });
    expect((await verify(skewed)).sub).toBe("1001");
    const expired = await google.idToken(claims, { issuedAt: seconds - 3700, lifetime: 3600 });
    expect(await rejection(verify(expired))).toBe("ERR_JWT_EXPIRED");
  });

  it("rejects a token whose email Google hasn't verified", async () => {
    const { google, verify } = await setup();
    const token = await google.idToken({ ...claims, email_verified: false });
    expect(await rejection(verify(token))).toBe("email_unverified");
    const missing = await google.idToken({ ...claims, email_verified: "true" });
    expect(await rejection(verify(missing))).toBe("email_unverified");
  });

  it("rejects unsigned tokens (alg none)", async () => {
    const { verify } = await setup();
    const token = new UnsecuredJWT({ ...claims, email_verified: true })
      .setIssuer(TEST_ISSUER)
      .setAudience(GOOGLE_CLIENT_ID)
      .setIssuedAt(seconds)
      .setExpirationTime(seconds + 3600)
      .encode();
    expect(await rejection(verify(token))).toMatch(/^ERR_/);
  });

  it("rejects HS256 tokens, even signed with the public key's bytes", async () => {
    const { google, verify } = await setup();
    const token = await new SignJWT({ ...claims, email_verified: true })
      .setProtectedHeader({ alg: "HS256", kid: "test-key" })
      .setIssuer(TEST_ISSUER)
      .setAudience(GOOGLE_CLIENT_ID)
      .setIssuedAt(seconds)
      .setExpirationTime(seconds + 3600)
      .sign(createSecretKey(Buffer.from(google.publicKeyPem)));
    expect(await rejection(verify(token))).toMatch(/^ERR_/);
  });

  it("rejects a token signed by another key", async () => {
    const { verify } = await setup();
    const other = await createGoogle({ audience: GOOGLE_CLIENT_ID, now: () => NOW });
    expect(await rejection(verify(await other.idToken(claims)))).toMatch(/^ERR_/);
  });

  it("rejects missing credentials and a missing client id", async () => {
    const { google, verify } = await setup();
    expect(await rejection(verify(""))).toBe("missing");
    expect(await rejection(verify("not-a-jwt"))).toMatch(/^ERR_/);
    const token = await google.idToken(claims);
    expect(await rejection(verify(token, { audience: null }))).toBe("not_configured");
  });
});

// POST /auth/google through the whole pipeline.
async function signInApp(env) {
  const app = await createTestApp({ env });
  const signIn = async (identity, extra = {}) => {
    const credential = await app.google.tokenFor(identity);
    return app.call("POST", "auth/google", { body: { credential, ...extra } });
  };
  const invite = async (fields = {}) => {
    const token = newInviteToken();
    const created = await app.store.invites.create({
      tokenHash: sha256Hex(token),
      label: "Fall 2026 class",
      pledgeClass: "Xi",
      personId: null,
      role: "member",
      maxUses: 1,
      expiresAt: new Date(app.now().getTime() + 86400000).toISOString(),
      createdBy: "Admin",
      ...fields,
    });
    return { token, invite: created };
  };
  return { app, signIn, invite };
}

describe("Google sign-in decisions", () => {
  it("links a roster email to an active member account", async () => {
    const { app, signIn } = await signInApp();
    const person = await app.addPerson({ name: "Roster Brother", email: "roster@example.com" });
    const result = await signIn({ sub: "g-1", email: "Roster@Example.com" });
    expect(result.status).toBe(200);
    expect(result.json).toMatchObject({
      authenticated: true,
      kind: "account",
      role: "member",
      status: "active",
      decision: "roster",
      account: { personId: person.id, verifiedVia: "roster_email", email: "roster@example.com" },
      person: { id: person.id, name: "Roster Brother" },
    });
    expect(result.cookie).toMatch(/^ent_portal=/);
    const me = await app.call("GET", "me", { cookie: result.cookie });
    expect(me.json.person.id).toBe(person.id);
  });

  it("matches a Cornell address by NetID", async () => {
    const { app, signIn } = await signInApp();
    const person = await app.addPerson({ netid: "abc123", email: "personal@example.com" });
    const result = await signIn({ sub: "g-2", email: "abc123@cornell.edu" });
    expect(result.json.account).toMatchObject({ personId: person.id, verifiedVia: "roster_netid" });
    expect(result.json.status).toBe("active");
  });

  it("does not match a NetID from another domain", async () => {
    const { app, signIn } = await signInApp();
    await app.addPerson({ netid: "abc123" });
    const result = await signIn({ sub: "g-3", email: "abc123@gmail.com" });
    expect(result.json).toMatchObject({ status: "pending", decision: "pending" });
  });

  it("makes a pending account when the profile is already linked", async () => {
    const { app, signIn } = await signInApp();
    const person = await app.addPerson({ email: "taken@example.com" });
    await app.addAccount({ personId: person.id });
    const result = await signIn({ sub: "g-4", email: "taken@example.com" });
    expect(result.json).toMatchObject({
      status: "pending",
      decision: "roster_taken",
      account: { personId: null, requestNote: "profile already linked" },
    });
  });

  it("uses an invite: active, with the invite's role and person, consumed once", async () => {
    const { app, signIn, invite } = await signInApp();
    const person = await app.addPerson({ name: "Invited Person" });
    const { token, invite: created } = await invite({ role: "admin", personId: person.id });
    const result = await signIn({ sub: "g-5", email: "new@example.com" }, { invite: token });
    expect(result.json).toMatchObject({
      status: "active",
      role: "admin",
      decision: "invite",
      account: { personId: person.id, verifiedVia: "invite" },
    });
    const [stored] = await app.store.invites.list();
    expect(stored).toMatchObject({ id: created.id, uses: 1 });
    const second = await signIn({ sub: "g-6", email: "other@example.com" }, { invite: token });
    expect(second.json).toMatchObject({ status: "pending", decision: "pending" });
  });

  it("never lets a single-use invite in twice, even at the same moment", async () => {
    const { app, invite } = await signInApp();
    const { token } = await invite({ maxUses: 1 });
    const credentials = await Promise.all(
      [1, 2, 3].map((n) =>
        app.google.tokenFor({ sub: `g-race${n}`, email: `race${n}@example.com` }),
      ),
    );
    const results = await Promise.all(
      credentials.map((credential) =>
        app.call("POST", "auth/google", { body: { credential, invite: token } }),
      ),
    );
    expect(results.map((result) => result.json.status).sort()).toEqual([
      "active",
      "pending",
      "pending",
    ]);
    expect((await app.store.invites.list())[0].uses).toBe(1);
  });

  it("doesn't link an invite's person that another account holds", async () => {
    const { app, signIn, invite } = await signInApp();
    const person = await app.addPerson();
    await app.addAccount({ personId: person.id });
    const { token } = await invite({ personId: person.id });
    const result = await signIn({ sub: "g-7", email: "x@example.com" }, { invite: token });
    expect(result.json).toMatchObject({ status: "active", account: { personId: null } });
  });

  it("ignores expired, revoked and malformed invites", async () => {
    const { app, signIn, invite } = await signInApp();
    const expired = await invite({ expiresAt: new Date(app.now().getTime() - 1000).toISOString() });
    const revoked = await invite();
    await app.store.invites.revoke(revoked.invite.id);
    const attempts = [expired.token, revoked.token, "short", "../../etc/passwd-but-long-enough"];
    for (const [index, token] of attempts.entries()) {
      const result = await signIn(
        { sub: `g-x${index}`, email: `x${index}@example.com` },
        { invite: token },
      );
      expect(result.json.status).toBe("pending");
    }
  });

  it("makes a pending account for anyone else, which reaches only its own pages", async () => {
    const { app, signIn } = await signInApp();
    const result = await signIn({ sub: "g-8", email: "stranger@example.com", name: "Stranger" });
    expect(result.status).toBe(200);
    expect(result.json).toMatchObject({ status: "pending", decision: "pending", role: "member" });
    const { cookie } = result;
    expect((await app.call("GET", "auth/session", { cookie })).json.status).toBe("pending");
    expect((await app.call("GET", "me", { cookie })).status).toBe(200);
    const bootstrap = await app.call("GET", "bootstrap", { cookie });
    expect(bootstrap.status).toBe(403);
    expect(bootstrap.json.error.code).toBe("pending_approval");
  });

  it("activates a pending account once the roster knows its email", async () => {
    const { app, signIn } = await signInApp();
    const first = await signIn({ sub: "g-9", email: "later@example.com" });
    expect(first.json.status).toBe("pending");
    const person = await app.addPerson({ email: "later@example.com" });
    const second = await signIn({ sub: "g-9", email: "later@example.com" });
    expect(second.json).toMatchObject({
      status: "active",
      decision: "roster",
      account: { id: first.json.account.id, personId: person.id },
    });
  });

  it("refreshes an existing account's details", async () => {
    const { app, signIn } = await signInApp();
    const person = await app.addPerson({ email: "same@example.com" });
    await signIn({ sub: "g-10", email: "same@example.com", name: "Old Name" });
    const again = await signIn({ sub: "g-10", email: "same@example.com", name: "New Name" });
    expect(again.json).toMatchObject({ decision: "existing", account: { name: "New Name" } });
    expect(again.json.account.personId).toBe(person.id);
    expect(again.json.account.lastLoginAt).toBe(app.now().toISOString());
  });

  it("refuses a disabled account with 403 account_disabled and no session", async () => {
    const { app, signIn } = await signInApp();
    await app.addAccount({ googleSub: "g-11", status: "disabled" });
    const result = await signIn({ sub: "g-11", email: "gone@example.com" });
    expect(result.status).toBe(403);
    expect(result.json.error.code).toBe("account_disabled");
    expect(result.cookie).toBeNull();
  });

  it("signs out a session whose account was disabled since", async () => {
    const { app } = await signInApp();
    const { account, cookie } = await app.member();
    await app.store.accounts.update(account.id, { status: "disabled" });
    const result = await app.call("GET", "people", { cookie });
    expect(result.status).toBe(401);
    expect(result.headers.getSetCookie()[0]).toContain("Max-Age=0");
  });

  it("answers 401 for a bad token and 503 when Google isn't configured", async () => {
    const { app } = await signInApp();
    const bad = await app.call("POST", "auth/google", { body: { credential: "not-a-token" } });
    expect(bad.status).toBe(401);
    expect(bad.json.error.code).toBe("unauthenticated");

    const unconfigured = await signInApp({ GOOGLE_CLIENT_ID: undefined });
    const result = await unconfigured.app.call("POST", "auth/google", {
      body: { credential: "x" },
    });
    expect(result.status).toBe(503);
    expect(result.json.error.code).toBe("google_not_configured");
    const session = await unconfigured.app.call("GET", "auth/session");
    expect(session.json.features).toEqual({ google: false, googleClientId: null });
  });

  it("audits every decision without the token", async () => {
    const { app } = await signInApp();
    await app.addPerson({ email: "audited@example.com" });
    const credential = await app.google.tokenFor({ sub: "g-12", email: "audited@example.com" });
    await app.call("POST", "auth/google", { body: { credential } });
    await app.call("POST", "auth/google", { body: { credential: "garbage" } });
    const entries = await app.store.audit.list();
    expect(entries.map((entry) => entry.details.decision)).toEqual(["rejected", "roster"]);
    const text = JSON.stringify(entries);
    expect(text).not.toContain(credential);
    expect(text).not.toContain(credential.split(".")[1]);
    expect(entries[1]).toMatchObject({ action: "auth.google", role: "member" });
    expect(entries[1].ipHash).toMatch(/^[0-9a-f]{32}$/);
  });
});
