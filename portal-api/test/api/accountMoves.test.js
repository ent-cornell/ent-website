// Keeping a portal account when a Google account goes away: a member moves their account to
// another Google account (POST /me/google), and an admin moves a profile to the new account of
// someone who already lost access (POST /admin/accounts/:id/move). Every name and address here
// is made up.
import { describe, expect, it } from "vitest";
import { ADMIN_PASSWORD, BROTHER_PASSWORD, createTestApp } from "../helpers/app.js";

const SAME = "That's the Google account you sign in with now. Pick another one.";
const TAKEN =
  "That Google account already has its own portal account. Ask an admin to move your profile to it.";

async function moveApp(options) {
  const app = await createTestApp(options);
  const signIn = async (identity) => {
    const credential = await app.google.tokenFor(identity);
    return app.call("POST", "auth/google", { body: { credential } });
  };
  const switchTo = async (cookie, identity, tokenOptions) => {
    const credential = await app.google.tokenFor(identity, tokenOptions);
    return app.call("POST", "me/google", { cookie, body: { credential } });
  };
  return { app, signIn, switchTo };
}

const auditOf = async (app, action) =>
  (await app.store.audit.list()).filter((entry) => entry.action === action);

describe("POST /me/google", () => {
  it("moves the account to the new Google account and keeps the session", async () => {
    const { app, signIn, switchTo } = await moveApp();
    const { account, person, cookie } = await app.member({
      person: { name: "Pat Example" },
      account: { googleSub: "g-school", email: "pat@school.example" },
    });
    const result = await switchTo(cookie, {
      sub: "g-personal",
      email: "Pat.Example@gmail.com",
      name: "Pat E",
    });
    expect(result.status).toBe(200);
    expect(result.json.account).toMatchObject({
      id: account.id,
      email: "pat.example@gmail.com",
      name: "Pat E",
      personId: person.id,
      status: "active",
    });
    expect(result.json.account).not.toHaveProperty("googleSub");
    expect(result.cookie).toBeNull();
    expect(await app.store.accounts.get(account.id)).toMatchObject({
      googleSub: "g-personal",
      emailVerified: true,
      role: "member",
      personId: person.id,
    });
    // The same session still works.
    const session = await app.call("GET", "auth/session", { cookie });
    expect(session.json).toMatchObject({ status: "active", account: { id: account.id } });

    // The new Google account signs in to the same portal account.
    const again = await signIn({ sub: "g-personal", email: "pat.example@gmail.com" });
    expect(again.json).toMatchObject({ decision: "existing", account: { id: account.id } });
    // The old one doesn't: it is a stranger now, waiting like any new sign-in.
    const old = await signIn({ sub: "g-school", email: "pat@school.example" });
    expect(old.json).toMatchObject({ status: "pending", decision: "pending" });
    expect(old.json.account.id).not.toBe(account.id);

    const [entry] = await auditOf(app, "account.google");
    expect(entry).toMatchObject({
      collection: "accounts",
      recordId: account.id,
      details: {
        result: "switched",
        changed: ["googleSub", "email"],
        from: "pat@school.example",
        to: "pat.example@gmail.com",
      },
    });
    expect(JSON.stringify(await app.store.audit.list())).not.toContain("eyJ");
  });

  it("gives no session to the old Google account when a switch lands during its sign-in", async () => {
    const { app, signIn } = await moveApp();
    const { account, person } = await app.member({
      account: { googleSub: "g-school", email: "pat@school.example" },
    });
    // The switch commits between the sign-in's lookup by Google ID and its refresh.
    const findByGoogleSub = app.store.accounts.findByGoogleSub;
    app.store.accounts.findByGoogleSub = async (sub) => {
      const found = await findByGoogleSub(sub);
      if (sub === "g-school") {
        await app.store.accounts.switchGoogle(account.id, {
          googleSub: "g-personal",
          email: "pat@gmail.com",
        });
      }
      return found;
    };
    const old = await signIn({ sub: "g-school", email: "pat@school.example" });
    expect(old.json).toMatchObject({ status: "pending", decision: "pending" });
    expect(old.json.account.id).not.toBe(account.id);
    expect(await app.store.accounts.get(account.id)).toMatchObject({
      googleSub: "g-personal",
      email: "pat@gmail.com",
      personId: person.id,
      status: "active",
    });
  });

  it("verifies the new token as sign-in does", async () => {
    const { app, switchTo } = await moveApp();
    const { account, cookie } = await app.member();
    const now = Math.floor(app.now().getTime() / 1000);
    const bad = [
      [{ audience: "another-client.apps.googleusercontent.com" }, {}],
      [{ issuer: "https://evil.example" }, {}],
      [{ issuedAt: now - 7200, lifetime: 3600 }, {}],
      [{}, { email_verified: false }],
    ];
    for (const [tokenOptions, claims] of bad) {
      const result = await switchTo(
        cookie,
        { sub: "g-new", email: "new@gmail.com", ...claims },
        tokenOptions,
      );
      expect(result.status).toBe(400);
      expect(result.json.error.fields).toEqual({ credential: "didn't work" });
    }
    const garbage = await app.call("POST", "me/google", {
      cookie,
      body: { credential: "not-a-token" },
    });
    expect(garbage.status).toBe(400);
    expect(await app.store.accounts.get(account.id)).toMatchObject({
      googleSub: account.googleSub,
    });
    const reasons = (await auditOf(app, "account.google")).map((entry) => entry.details.result);
    expect(reasons).toEqual(["rejected", "rejected", "rejected", "rejected", "rejected"]);
  });

  it("refuses the Google account it already has, and one another portal account has", async () => {
    const { app, signIn, switchTo } = await moveApp();
    const { account, cookie } = await app.member({ account: { googleSub: "g-mine" } });
    const same = await switchTo(cookie, { sub: "g-mine", email: "me@gmail.com" });
    expect(same.status).toBe(400);
    expect(same.json.error).toMatchObject({
      message: SAME,
      fields: { credential: "same account" },
    });

    // A Google account that signed in on its own and waits as pending is someone's account too.
    await signIn({ sub: "g-waiting", email: "waiting@gmail.com" });
    const taken = await switchTo(cookie, { sub: "g-waiting", email: "waiting@gmail.com" });
    expect(taken.status).toBe(409);
    expect(taken.json.error).toMatchObject({ message: TAKEN });
    const other = await app.addAccount({ googleSub: "g-other" });
    expect((await switchTo(cookie, { sub: "g-other", email: "o@gmail.com" })).status).toBe(409);
    expect(await app.store.accounts.get(account.id)).toMatchObject({ googleSub: "g-mine" });
    expect(await app.store.accounts.get(other.id)).toMatchObject({ googleSub: "g-other" });
    const details = (await auditOf(app, "account.google")).map((entry) => entry.details).reverse();
    expect(details).toEqual([
      { result: "refused", reason: "same_account" },
      { result: "refused", reason: "taken" },
      { result: "refused", reason: "taken" },
    ]);
  });

  it("is only for an active member's own Google session", async () => {
    const { app, switchTo } = await moveApp();
    const brother = await app.login(BROTHER_PASSWORD);
    const admin = await app.login(ADMIN_PASSWORD);
    const pending = await app.addAccount({ status: "pending", verifiedVia: null });
    const pendingCookie = await app.sessionCookie({ accountId: pending.id });
    const disabled = await app.addAccount({ status: "disabled" });
    const disabledCookie = await app.sessionCookie({ accountId: disabled.id });
    const identity = { sub: "g-new", email: "new@gmail.com" };
    const answers = [
      [undefined, 401, "unauthenticated"],
      [brother, 403, "sign_in_required"],
      [admin, 403, "forbidden"],
      [pendingCookie, 403, "pending_approval"],
      [disabledCookie, 401, "unauthenticated"],
    ];
    for (const [cookie, status, code] of answers) {
      const result = await switchTo(cookie, identity);
      expect(result.status).toBe(status);
      expect(result.json.error.code).toBe(code);
    }
    expect(await app.store.accounts.findByGoogleSub("g-new")).toBeNull();
  });

  it("answers 403 when an admin disables the account while the move is under way", async () => {
    const { app, switchTo } = await moveApp();
    const { account, cookie } = await app.member();
    const switchGoogle = app.store.accounts.switchGoogle;
    app.store.accounts.switchGoogle = async (...args) => {
      await app.store.accounts.update(account.id, { status: "disabled" });
      return switchGoogle(...args);
    };
    const result = await switchTo(cookie, { sub: "g-late", email: "late@gmail.com" });
    expect(result.status).toBe(403);
    expect(result.json.error.code).toBe("account_disabled");
    expect(await app.store.accounts.get(account.id)).toMatchObject({
      status: "disabled",
      googleSub: account.googleSub,
    });
  });

  it("allows 5 tries an hour per account, right or wrong", async () => {
    const { app, switchTo } = await moveApp();
    const { cookie } = await app.member({ account: { googleSub: "g-start" } });
    for (let n = 0; n < 5; n += 1) {
      const sub = n % 2 === 0 ? `g-try-${n}` : "g-start";
      expect((await switchTo(cookie, { sub, email: `try${n}@gmail.com` })).status).not.toBe(429);
    }
    const blocked = await switchTo(cookie, { sub: "g-last", email: "last@gmail.com" });
    expect(blocked.status).toBe(429);
    expect(blocked.headers.get("retry-after")).toBeTruthy();
    app.advance(3601);
    expect((await switchTo(cookie, { sub: "g-last", email: "last@gmail.com" })).status).toBe(200);
  });

  it("answers 503 while Google sign-in isn't set up", async () => {
    const { app, switchTo } = await moveApp({ env: { GOOGLE_CLIENT_ID: undefined } });
    const { cookie } = await app.member();
    const result = await switchTo(cookie, { sub: "g-new", email: "new@gmail.com" });
    expect(result.status).toBe(503);
  });
});

describe("POST /admin/accounts/:id/move", () => {
  // A member who lost their school Google account and signed in with a new one.
  async function lostAccess() {
    const context = await moveApp();
    const { app, signIn } = context;
    const admin = await app.adminAccount({ person: { name: "Alex Admin" } });
    const old = await app.member({
      person: { name: "Pat Example" },
      account: { googleSub: "g-school", email: "pat@school.example" },
    });
    const fresh = await signIn({ sub: "g-personal", email: "pat@gmail.com" });
    expect(fresh.json.status).toBe("pending");
    const move = (toId, body, cookie = admin.cookie) =>
      app.call("POST", `admin/accounts/${toId}/move`, { cookie, body });
    return { ...context, admin, old, fresh, move };
  }

  it("moves the profile, disables the old account and audits it", async () => {
    const { app, signIn, old, fresh, move } = await lostAccess();
    const result = await move(fresh.json.account.id, {
      fromAccountId: old.account.id,
      personId: old.person.id,
    });
    expect(result.status).toBe(200);
    expect(result.json.from).toMatchObject({
      id: old.account.id,
      status: "disabled",
      personId: null,
    });
    expect(result.json.to).toMatchObject({
      id: fresh.json.account.id,
      status: "active",
      personId: old.person.id,
      verifiedVia: "admin",
    });
    // The new Google account is in, with the profile; the old one is shut out.
    const session = await app.call("GET", "auth/session", { cookie: fresh.cookie });
    expect(session.json).toMatchObject({ status: "active", person: { id: old.person.id } });
    expect((await app.call("GET", "me", { cookie: old.cookie })).status).toBe(401);
    const back = await signIn({ sub: "g-school", email: "pat@school.example" });
    expect(back.status).toBe(403);
    expect(back.json.error.code).toBe("account_disabled");
    const [entry] = await auditOf(app, "account.move");
    expect(entry).toMatchObject({
      collection: "accounts",
      recordId: fresh.json.account.id,
      details: { fromAccountId: old.account.id, personId: old.person.id, revokedInvites: 0 },
    });
  });

  it("moves a profile to an account a code let in without one", async () => {
    const { app, old, move } = await lostAccess();
    const coded = await app.addAccount({ verifiedVia: "invite" });
    const result = await move(coded.id, { fromAccountId: old.account.id, personId: old.person.id });
    expect(result.status).toBe(200);
    expect(result.json.to).toMatchObject({ personId: old.person.id, verifiedVia: "invite" });
  });

  it("refuses what would lose or swap a profile", async () => {
    const { app, admin, old, fresh, move } = await lostAccess();
    const to = fresh.json.account.id;
    const body = { fromAccountId: old.account.id, personId: old.person.id };
    const other = await app.member({ person: { name: "Sam Sample" } });
    const off = await app.addAccount({ status: "disabled" });
    const cases = [
      [to, { ...body, personId: other.person.id }, 409, { personId: "moved" }],
      [other.account.id, body, 409, { personId: "already linked" }],
      [off.id, body, 409, null],
      [old.account.id, body, 400, { fromAccountId: "same account" }],
      ["a_missing000", body, 404, null],
      ["not-an-id", body, 404, null],
      [to, { ...body, fromAccountId: "a_missing000" }, 404, null],
      [to, { ...body, fromAccountId: "nope" }, 400, { fromAccountId: "not a valid id" }],
      [to, { fromAccountId: old.account.id }, 400, { personId: "required" }],
    ];
    for (const [target, sent, status, fields] of cases) {
      const result = await move(target, sent);
      expect(result.status).toBe(status);
      expect(result.json.error.fields ?? null).toEqual(fields);
    }
    // An admin can't move away the profile they sign in with.
    const own = await move(to, { fromAccountId: admin.account.id, personId: admin.person.id });
    expect(own.status).toBe(403);
    // Members and the brother password aren't admins.
    expect((await move(to, body, other.cookie)).status).toBe(403);
    expect((await move(to, body, await app.login(BROTHER_PASSWORD))).status).toBe(403);
    expect(await app.store.accounts.get(old.account.id)).toMatchObject({
      status: "active",
      personId: old.person.id,
    });
    expect(await auditOf(app, "account.move")).toEqual([]);
  });

  it("works with the admin password, and takes back an old admin account's open invites", async () => {
    const { app, signIn, move } = await lostAccess();
    const leaving = await app.adminAccount({ person: { name: "Former Admin" } });
    await app.call("POST", "admin/invites", {
      cookie: leaving.cookie,
      body: { label: "Left open", maxUses: 3 },
    });
    const fresh = await signIn({ sub: "g-new-admin", email: "former@gmail.com" });
    const result = await move(
      fresh.json.account.id,
      { fromAccountId: leaving.account.id, personId: leaving.person.id },
      await app.login(ADMIN_PASSWORD),
    );
    expect(result.status).toBe(200);
    // The role stays behind: the new account is a member until an admin promotes it.
    expect(result.json.to).toMatchObject({ role: "member", status: "active" });
    const [invite] = await app.store.invites.list();
    expect(invite.revokedAt).not.toBeNull();
    const [entry] = await auditOf(app, "account.move");
    expect(entry.details.revokedInvites).toBe(1);
  });
});
