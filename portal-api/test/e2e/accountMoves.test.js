// Keeping a portal account when a Google account goes away, end to end on Postgres: a member
// moves their account to a personal Google account, and an admin moves the profile of a member
// who already lost theirs. Every name and address here is made up.
import { describe, expect, it } from "vitest";
import { BROTHER_PASSWORD } from "../helpers/app.js";
import { createPortal, created, e2eDatabase } from "./helpers.js";

const db = e2eDatabase();

describe("account moves", () => {
  it("let a member move their account to another Google account", async () => {
    const portal = await createPortal();
    const admin = await portal.admin();
    const person = await created(portal, admin, "people", {
      name: "Moving Brother",
      status: "active",
      email: "mover@gmail.com",
    });
    const school = { sub: "g-school-e2e", email: "mover@gmail.com" };
    const member = await portal.signIn(school);
    expect(member.json).toMatchObject({ decision: "roster", account: { personId: person.id } });

    const credential = await portal.google.tokenFor({
      sub: "g-personal-e2e",
      email: "mover.personal@gmail.com",
    });
    const moved = await portal.call("POST", "me/google", {
      cookie: member.cookie,
      body: { credential },
    });
    expect(moved.status).toBe(200);
    expect(moved.json.account).toMatchObject({
      id: member.json.account.id,
      email: "mover.personal@gmail.com",
      personId: person.id,
    });
    const { rows } = await db.sql.query("select google_sub, email from accounts");
    expect(rows).toEqual([{ google_sub: "g-personal-e2e", email: "mover.personal@gmail.com" }]);
    expect((await portal.call("GET", "me", { cookie: member.cookie })).status).toBe(200);

    // The old Google account is a stranger now; the profile email still names it, so it waits.
    const old = await portal.signIn(school);
    expect(old.json).toMatchObject({ status: "pending", decision: "roster_taken" });
    const audit = await db.store.audit.list();
    expect(audit.find((entry) => entry.action === "account.google").details).toEqual({
      result: "switched",
      changed: ["googleSub", "email"],
      from: "mover@gmail.com",
      to: "mover.personal@gmail.com",
    });
  });

  it("let an admin move a profile to the new account of a member who lost theirs", async () => {
    const portal = await createPortal();
    const admin = await portal.admin();
    const person = await created(portal, admin, "people", {
      name: "Lost Brother",
      status: "active",
      email: "lost@gmail.com",
    });
    const lost = await portal.signIn({ sub: "g-lost", email: "lost@gmail.com" });
    const fresh = await portal.signIn({ sub: "g-found", email: "found@example.com" });
    expect(fresh.json.status).toBe("pending");
    const result = await portal.call("POST", `admin/accounts/${fresh.json.account.id}/move`, {
      cookie: admin,
      body: { fromAccountId: lost.json.account.id, personId: person.id },
    });
    expect(result.status).toBe(200);
    const { rows } = await db.sql.query(
      "select google_sub, person_id, status from accounts order by google_sub",
    );
    expect(rows).toEqual([
      { google_sub: "g-found", person_id: person.id, status: "active" },
      { google_sub: "g-lost", person_id: null, status: "disabled" },
    ]);
    const boot = await portal.call("GET", "bootstrap", { cookie: fresh.cookie });
    expect(boot.status).toBe(200);
    expect(boot.json.person).toMatchObject({ id: person.id });
    expect((await portal.signIn({ sub: "g-lost", email: "lost@gmail.com" })).status).toBe(403);
  });

  it("let a member change the email the chapter reaches them at", async () => {
    const portal = await createPortal();
    const admin = await portal.admin();
    const person = await created(portal, admin, "people", {
      name: "Contact Brother",
      status: "active",
      email: "contact@school.example",
    });
    await created(portal, admin, "people", {
      name: "Other Brother",
      status: "active",
      email: "taken@gmail.com",
    });
    const invite = await portal.call("POST", "admin/invites", {
      cookie: admin,
      body: { label: "For Contact Brother", personId: person.id },
    });
    const member = await portal.signIn(
      { sub: "g-contact", email: "contact@gmail.com" },
      invite.json.token,
    );
    expect(member.json).toMatchObject({ status: "active", account: { personId: person.id } });
    const me = await portal.call("GET", "me", { cookie: member.cookie });
    expect(me.json.person.email).toBe("contact@school.example");

    const taken = await portal.call("PATCH", "me/profile", {
      cookie: member.cookie,
      body: { email: "Taken@Gmail.com" },
      headers: { "If-Match": String(me.json.person.version) },
    });
    expect(taken.status).toBe(409);
    expect(taken.json.error.fields).toEqual({ email: "already used" });

    const changed = await portal.call("PATCH", "me/profile", {
      cookie: member.cookie,
      body: { email: "Contact.Personal@Gmail.com" },
      headers: { "If-Match": String(me.json.person.version) },
    });
    expect(changed.status).toBe(200);
    expect(changed.json.person.email).toBe("contact.personal@gmail.com");
    const { rows } = await db.sql.query("select email from people where id = $1", [person.id]);
    expect(rows).toEqual([{ email: "contact.personal@gmail.com" }]);
    // Admins see it; the brother password never does.
    const brother = await portal.login(BROTHER_PASSWORD);
    const read = await portal.call("GET", `people/${person.id}`, { cookie: brother });
    expect(read.json.item).not.toHaveProperty("email");
    const byAdmin = await portal.call("GET", `people/${person.id}`, { cookie: admin });
    expect(byAdmin.json.item.email).toBe("contact.personal@gmail.com");
  });
});
