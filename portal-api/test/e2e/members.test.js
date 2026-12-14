// Members, end to end on Postgres: an invite brings a new member in, the roster recognises a
// brother's email or NetID, a stranger waits for an admin, and a member confirms or corrects
// what an enrichment import filled in. All names and addresses here are made up. A token's hd
// is the Google Workspace domain of the account: Google hosts example.com and cornell.edu here.
import { describe, expect, it } from "vitest";
import { createPortal, created, e2eDatabase } from "./helpers.js";

const db = e2eDatabase();

describe("an invite", () => {
  it("brings in a new member, who edits only their own profile and deletes nothing", async () => {
    const portal = await createPortal();
    const admin = await portal.admin();
    const other = await created(portal, admin, "people", {
      name: "Other Brother",
      status: "active",
    });
    const venture = await created(portal, admin, "ventures", { name: "Example Ventures" });

    const invite = await portal.call("POST", "admin/invites", {
      cookie: admin,
      body: { label: "Xi class", pledgeClass: "Xi", maxUses: 1, expiresInDays: 7 },
    });
    expect(invite.status).toBe(201);
    const { token, url } = invite.json;
    expect(url).toBe(`https://www.entcornell.com/portal/join#invite=${token}`);
    const check = await portal.call("POST", "auth/invite", { body: { token } });
    expect(check.json).toMatchObject({ valid: true, label: "Xi class", pledgeClass: "Xi" });

    const who = { sub: "google-new-1", email: "new.member@example.com", name: "New Member" };
    const signIn = await portal.signIn(who, token);
    expect(signIn.status).toBe(200);
    expect(signIn.json).toMatchObject({
      decision: "invite",
      kind: "account",
      role: "member",
      status: "active",
      account: { personId: null, verifiedVia: "invite", email: "new.member@example.com" },
    });
    expect(signIn.json.account).not.toHaveProperty("googleSub");
    const cookie = signIn.cookie;
    const usedUp = await portal.call("POST", "auth/invite", { body: { token } });
    expect(usedUp.json).toMatchObject({ valid: false, reason: "used_up" });
    const late = await portal.signIn({ sub: "google-late", email: "late@example.com" }, token);
    expect(late.json).toMatchObject({ decision: "pending", status: "pending" });

    const profile = await portal.call("POST", "me/profile", {
      cookie,
      body: { name: "New Member", headline: "Robotics and climate" },
    });
    expect(profile.status).toBe(201);
    const me = profile.json.person;
    expect(me).toMatchObject({ status: "new_member", pledgeClass: "Xi", claimed: true });
    expect(me.reviewedAt).not.toBeNull();
    expect(profile.json.account.personId).toBe(me.id);

    const own = await portal.call("PATCH", "me/profile", {
      cookie,
      body: { currentCompany: "Example Co" },
    });
    expect(own.status).toBe(200);
    expect(own.json.person).toMatchObject({
      currentCompany: "Example Co",
      updatedBy: "New Member",
    });
    const ownById = await portal.call("PATCH", `people/${me.id}`, {
      cookie,
      body: { hometown: "Ithaca, NY" },
    });
    expect(ownById.status).toBe(200);
    const notMine = await portal.call("PATCH", `people/${other.id}`, {
      cookie,
      body: { headline: "Not mine to change" },
    });
    expect(notMine.status).toBe(403);
    const hide = await portal.call("PATCH", "me/profile", { cookie, body: { hidden: true } });
    expect(hide.json.error.fields).toEqual({ hidden: "admin only" });
    const ventureEdit = await portal.call("PATCH", `ventures/${venture.id}`, {
      cookie,
      body: { tagline: "Tools for founders" },
    });
    expect(ventureEdit.status).toBe(200);
    for (const route of [`people/${other.id}`, `ventures/${venture.id}`, `people/${me.id}`]) {
      const deletion = await portal.call("DELETE", route, { cookie });
      expect(deletion.status).toBe(403);
    }
    expect(await db.store.listDeleted()).toMatchObject({ people: [], ventures: [] });
    expect(await db.store.get("people", other.id)).toMatchObject({ headline: null, version: 1 });

    const audit = JSON.stringify(await db.store.audit.list());
    expect(audit).toContain('"decision":"invite"');
    expect(audit).not.toContain(token);
  });

  it("gives a new member one profile, even when two saves arrive together", async () => {
    const portal = await createPortal();
    const admin = await portal.admin();
    const invite = await portal.call("POST", "admin/invites", {
      cookie: admin,
      body: { label: "Xi class", pledgeClass: "Xi", maxUses: 1 },
    });
    const who = { sub: "google-double", email: "double.save@example.com" };
    const { cookie } = await portal.signIn(who, invite.json.token);

    const save = () => portal.call("POST", "me/profile", { cookie, body: { name: "Double Save" } });
    const results = await Promise.all([save(), save()]);
    expect(results.map((result) => result.status).sort()).toEqual([201, 409]);
    const saved = results.find((result) => result.status === 201).json.person;
    expect(results.find((result) => result.status === 409).json.error).toMatchObject({
      code: "conflict",
      message: "You already have a profile.",
    });
    expect((await db.store.list("people")).map((person) => person.id)).toEqual([saved.id]);
    expect(await db.store.accounts.findByGoogleSub("google-double")).toMatchObject({
      personId: saved.id,
    });
  });
});

describe("the roster", () => {
  it("links a brother by email or NetID at first sign-in, and only once", async () => {
    const portal = await createPortal();
    const admin = await portal.admin();
    const byEmail = await created(portal, admin, "people", {
      name: "Roster Member",
      status: "active",
      email: "roster.member@example.com",
    });
    const byNetid = await created(portal, admin, "people", {
      name: "Netid Member",
      status: "alumni",
      netid: "nm123",
    });

    const hd = "example.com";
    const first = await portal.signIn({
      sub: "g-roster-1",
      email: "Roster.Member@Example.com",
      hd,
    });
    expect(first.json).toMatchObject({
      decision: "roster",
      status: "active",
      account: { personId: byEmail.id, verifiedVia: "roster_email" },
      person: { id: byEmail.id, claimed: true },
    });
    const second = await portal.signIn({
      sub: "g-roster-2",
      email: "nm123@cornell.edu",
      hd: "cornell.edu",
    });
    expect(second.json).toMatchObject({
      decision: "roster",
      account: { personId: byNetid.id, verifiedVia: "roster_netid" },
    });
    const copycat = await portal.signIn({
      sub: "g-roster-3",
      email: "roster.member@example.com",
      hd,
    });
    expect(copycat.json).toMatchObject({
      decision: "roster_taken",
      status: "pending",
      account: { personId: null, requestNote: "profile already linked" },
    });

    const again = await portal.signIn({
      sub: "g-roster-1",
      email: "roster.member@example.com",
      hd,
    });
    expect(again.json).toMatchObject({ decision: "existing", account: { personId: byEmail.id } });
    const stored = await db.store.accounts.findByGoogleSub("g-roster-1");
    expect(stored.lastLoginAt).not.toBeNull();
  });

  it("never matches an email or NetID that came from enrichment", async () => {
    const portal = await createPortal();
    const admin = await portal.admin();
    const person = await created(portal, admin, "people", {
      name: "Quiet Brother",
      status: "active",
    });
    // A batch can't mark a sign-in field as found in public sources...
    const batch = await portal.call("POST", "admin/import", {
      cookie: admin,
      body: {
        collections: {
          people: [{ id: person.id, email: "guessed@example.com", enrichedFields: ["email"] }],
        },
      },
    });
    expect(batch.status).toBe(400);
    expect(batch.json.error.fields).toEqual({
      "people.0.enrichedFields": "email and netid can't be marked enriched",
    });
    // ...and one stored that way before this rule never signs anyone in.
    await db.sql.query(
      "update people set email = $2, netid = $3, enriched_fields = '{email,netid}' where id = $1",
      [person.id, "guessed@example.com", "qb123"],
    );
    for (const who of [
      { sub: "g-guess-1", email: "guessed@example.com", hd: "example.com" },
      { sub: "g-guess-2", email: "qb123@cornell.edu", hd: "cornell.edu" },
    ]) {
      const result = await portal.signIn(who);
      expect(result.json).toMatchObject({ decision: "pending", account: { personId: null } });
    }
  });
});

describe("a stranger", () => {
  it("waits as pending until an admin approves and links them", async () => {
    const portal = await createPortal();
    const admin = await portal.admin();
    const person = await created(portal, admin, "people", { name: "Quiet Alum", status: "alumni" });

    const pending = await portal.signIn({ sub: "g-stranger", email: "stranger@example.com" });
    expect(pending.json).toMatchObject({ decision: "pending", status: "pending" });
    const cookie = pending.cookie;
    const blocked = await portal.call("GET", "bootstrap", { cookie });
    expect(blocked.status).toBe(403);
    expect(blocked.json.error.code).toBe("pending_approval");
    expect((await portal.call("GET", "people", { cookie })).status).toBe(403);
    expect((await portal.call("GET", "me", { cookie })).status).toBe(200);
    const note = await portal.call("PATCH", "me/request", {
      cookie,
      body: { note: "Alum from the Xi class" },
    });
    expect(note.json.account).toMatchObject({ requestNote: "Alum from the Xi class" });

    const queue = await portal.call("GET", "admin/accounts?status=pending", { cookie: admin });
    expect(queue.json.accounts).toEqual([
      expect.objectContaining({ requestNote: "Alum from the Xi class", googleSub: "g-stranger" }),
    ]);
    const { id, version } = queue.json.accounts[0];
    const stale = await portal.call("PATCH", `admin/accounts/${id}`, {
      cookie: admin,
      headers: { "If-Match": String(version + 1) },
      body: { status: "active" },
    });
    expect(stale.status).toBe(409);
    const approved = await portal.call("PATCH", `admin/accounts/${id}`, {
      cookie: admin,
      headers: { "If-Match": String(version) },
      body: { status: "active", personId: person.id },
    });
    expect(approved.status).toBe(200);
    expect(approved.json.account).toMatchObject({
      status: "active",
      verifiedVia: "admin",
      personId: person.id,
    });

    // The same session works now: accounts are reloaded on every request.
    const open = await portal.call("GET", "bootstrap", { cookie });
    expect(open.status).toBe(200);
    expect(open.json).toMatchObject({ status: "active", person: { id: person.id } });
  });
});

describe("enriched profiles", () => {
  it("merge an import batch, and the member confirms or corrects it", async () => {
    const portal = await createPortal();
    const admin = await portal.admin();
    const person = await created(portal, admin, "people", {
      name: "Enriched Member",
      status: "active",
      email: "enriched@example.com",
      headline: "Written by the member",
    });
    const signIn = await portal.signIn({
      sub: "g-enriched",
      email: "enriched@example.com",
      hd: "example.com",
    });
    const cookie = signIn.cookie;

    const batch = await portal.call("POST", "admin/import", {
      cookie: admin,
      body: {
        collections: {
          people: [
            {
              id: person.id,
              linkedin: "https://www.linkedin.com/in/enriched-example",
              interests: ["Climate", "Robotics"],
              sources: [
                {
                  kind: "linkedin",
                  ref: "https://www.linkedin.com/in/enriched-example",
                  asOf: "2026-12-01",
                },
              ],
              enrichedFields: ["linkedin", "interests"],
            },
          ],
        },
      },
    });
    expect(batch.status).toBe(200);
    expect(batch.json.imported.people).toEqual({ inserted: 0, updated: 1 });

    const me = await portal.call("GET", "me", { cookie });
    expect(me.json.person).toMatchObject({
      name: "Enriched Member",
      email: "enriched@example.com",
      headline: "Written by the member",
      linkedin: "https://www.linkedin.com/in/enriched-example",
      interests: ["Climate", "Robotics"],
      enrichedFields: ["linkedin", "interests"],
    });

    const corrected = await portal.call("PATCH", "me/profile", {
      cookie,
      body: { interests: ["Robotics"] },
    });
    expect(corrected.json.person).toMatchObject({
      interests: ["Robotics"],
      enrichedFields: ["linkedin"],
    });
    const reviewed = await portal.call("POST", "me/review", { cookie });
    expect(reviewed.json.person).toMatchObject({ enrichedFields: [] });
    expect(reviewed.json.person.reviewedAt).not.toBeNull();

    const wrong = await portal.call("POST", "admin/import", {
      cookie: admin,
      body: { collections: { people: [{ id: person.id, enrichedFields: ["salary"] }] } },
    });
    expect(wrong.status).toBe(400);
    expect(wrong.json.error.fields).toEqual({
      "people.0.enrichedFields": "lists a field people don't have",
    });
  });
});
