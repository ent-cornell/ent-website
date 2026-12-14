import { describe, expect, it } from "vitest";
import { ADMIN_PASSWORD, createTestApp } from "../helpers/app.js";

async function inviteFor(app, fields = {}) {
  const admin = await app.adminAccount();
  const result = await app.call("POST", "admin/invites", {
    cookie: admin.cookie,
    body: { label: "Xi class", pledgeClass: "Xi", ...fields },
  });
  return result.json;
}

describe("GET /me", () => {
  it("returns the account and its person", async () => {
    const app = await createTestApp();
    const { account, person, cookie } = await app.member();
    const { json } = await app.call("GET", "me", { cookie });
    expect(json.account).toMatchObject({ id: account.id, personId: person.id, role: "member" });
    expect(json.person).toMatchObject({ id: person.id, claimed: true });
  });

  it("returns nulls for the shared passwords and 401 when signed out", async () => {
    const app = await createTestApp();
    const cookie = await app.login(ADMIN_PASSWORD);
    expect((await app.call("GET", "me", { cookie })).json).toEqual({ account: null, person: null });
    const signedOut = await app.call("GET", "me");
    expect(signedOut.status).toBe(401);
    expect(signedOut.json.error.code).toBe("unauthenticated");
  });
});

describe("POST /me/profile", () => {
  it("creates and links a profile for a member without one", async () => {
    const app = await createTestApp();
    const created = await app.addAccount({ personId: null, name: "Google Name" });
    const cookie = await app.sessionCookie({ accountId: created.id });
    const result = await app.call("POST", "me/profile", {
      cookie,
      body: { name: "Pat New", majors: "CS", openTo: ["coffee_chats"] },
    });
    expect(result.status).toBe(201);
    expect(result.json.person).toMatchObject({
      name: "Pat New",
      status: "new_member",
      pledgeClass: null,
      createdBy: "Google Name",
      claimed: true,
    });
    expect(result.json.person.reviewedAt).toBe(app.now().toISOString());
    expect(result.json.account.personId).toBe(result.json.person.id);
    const me = await app.call("GET", "me", { cookie });
    expect(me.json.person.id).toBe(result.json.person.id);
  });

  it("takes the pledge class of the invite the member joined with", async () => {
    const app = await createTestApp();
    const { token } = await inviteFor(app, { pledgeClass: "Omicron" });
    const credential = await app.google.tokenFor({ sub: "g-new", email: "new@example.com" });
    const signedIn = await app.call("POST", "auth/google", { body: { credential, invite: token } });
    expect(signedIn.json.status).toBe("active");
    const result = await app.call("POST", "me/profile", {
      cookie: signedIn.cookie,
      body: { name: "New Member" },
    });
    expect(result.json.person).toMatchObject({ pledgeClass: "Omicron", status: "new_member" });
  });

  it("lets the body override the defaults, within the member's rights", async () => {
    const app = await createTestApp();
    const created = await app.addAccount();
    const cookie = await app.sessionCookie({ accountId: created.id });
    const hidden = await app.call("POST", "me/profile", {
      cookie,
      body: { name: "Alum", status: "alumni", hidden: true },
    });
    expect(hidden.status).toBe(400);
    expect(hidden.json.error.fields).toEqual({ hidden: "admin only" });
    const result = await app.call("POST", "me/profile", {
      cookie,
      body: { name: "Alum", status: "alumni", pledgeClass: "Pi" },
    });
    expect(result.json.person).toMatchObject({ status: "alumni", pledgeClass: "Pi" });
  });

  it("refuses a second profile", async () => {
    const app = await createTestApp();
    const { cookie } = await app.member();
    const result = await app.call("POST", "me/profile", { cookie, body: { name: "Again" } });
    expect(result.status).toBe(409);
    expect(result.json.error.code).toBe("conflict");
  });

  it("makes one profile when two saves arrive together", async () => {
    const app = await createTestApp();
    const created = await app.addAccount();
    const cookie = await app.sessionCookie({ accountId: created.id });
    const save = () => app.call("POST", "me/profile", { cookie, body: { name: "Double" } });
    const results = await Promise.all([save(), save()]);
    expect(results.map((result) => result.status).sort()).toEqual([201, 409]);
    expect(results.find((result) => result.status === 409).json.error.message).toBe(
      "You already have a profile.",
    );
    const people = await app.store.list("people");
    expect(people).toHaveLength(1);
    expect((await app.store.accounts.get(created.id)).personId).toBe(people[0].id);
  });

  it("takes the member's own email and NetID", async () => {
    const app = await createTestApp();
    const created = await app.addAccount();
    const cookie = await app.sessionCookie({ accountId: created.id });
    const result = await app.call("POST", "me/profile", {
      cookie,
      body: { name: "Pat", email: "pat@example.com", netid: "pb123" },
    });
    expect(result.status).toBe(201);
    expect(result.json.person).toMatchObject({ email: "pat@example.com", netid: "pb123" });
  });

  it("isn't for the admin password, which has no account", async () => {
    const app = await createTestApp();
    const cookie = await app.login(ADMIN_PASSWORD);
    const result = await app.call("POST", "me/profile", { cookie, body: { name: "x" } });
    expect(result.status).toBe(403);
  });
});

describe("PATCH /me/profile", () => {
  it("updates the member's own profile", async () => {
    const app = await createTestApp();
    const { person, cookie } = await app.member();
    const result = await app.call("PATCH", "me/profile", {
      cookie,
      body: { headline: "Founder", industries: ["Climate"] },
    });
    expect(result.status).toBe(200);
    expect(result.json.person).toMatchObject({
      id: person.id,
      headline: "Founder",
      industries: ["Climate"],
      version: 2,
    });
  });

  it("answers 404 without a profile", async () => {
    const app = await createTestApp();
    const created = await app.addAccount();
    const cookie = await app.sessionCookie({ accountId: created.id });
    const result = await app.call("PATCH", "me/profile", { cookie, body: { headline: "x" } });
    expect(result.status).toBe(404);
  });

  it("refuses server-owned and adminOnly fields", async () => {
    const app = await createTestApp();
    const { cookie } = await app.member();
    const result = await app.call("PATCH", "me/profile", {
      cookie,
      body: { reviewedAt: "2026-01-01", enrichedFields: [], hidden: false },
    });
    expect(result.json.error.fields).toEqual({
      reviewedAt: "set by the server",
      enrichedFields: "set by the server",
      hidden: "admin only",
    });
  });
});

describe("POST /me/review", () => {
  it("marks the profile reviewed and clears the unconfirmed public-source fields", async () => {
    const app = await createTestApp();
    const { person, cookie } = await app.member();
    await app.store.importCollections(
      {
        people: [
          {
            ...Object.fromEntries(
              Object.entries(person).filter(
                ([key]) =>
                  ![
                    "createdAt",
                    "updatedAt",
                    "createdBy",
                    "updatedBy",
                    "deletedAt",
                    "version",
                    "claimed",
                    "reviewedAt",
                  ].includes(key),
              ),
            ),
            headline: "From LinkedIn",
            enrichedFields: ["headline"],
          },
        ],
      },
      { actor: "Admin" },
    );
    const before = await app.call("GET", "me", { cookie });
    expect(before.json.person).toMatchObject({ enrichedFields: ["headline"], reviewedAt: null });
    app.advance(60);
    const result = await app.call("POST", "me/review", { cookie });
    expect(result.json.person).toMatchObject({
      enrichedFields: [],
      reviewedAt: app.now().toISOString(),
      headline: "From LinkedIn",
    });
  });
});
