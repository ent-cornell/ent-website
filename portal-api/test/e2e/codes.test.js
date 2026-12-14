// Invite codes end to end on Postgres: an admin makes an invite, a stranger signs in with Google
// and waits as pending, types the code and is in, linked to the invite's person; a wrong code,
// a used-up one and too many tries are turned away. All names and addresses here are made up.
import { describe, expect, it } from "vitest";
import { inviteCodeHash } from "../../lib/auth/inviteCode.js";
import { SESSION_SECRET } from "../helpers/app.js";
import { createPortal, created, e2eDatabase } from "./helpers.js";

const db = e2eDatabase();
const WRONG = "That code doesn't work. Check it with whoever sent it.";

describe("invite codes", () => {
  it("let a pending account in with the invite's person, once per use", async () => {
    const portal = await createPortal();
    const admin = await portal.admin();
    const person = await created(portal, admin, "people", {
      name: "Coded Brother",
      status: "active",
    });
    const made = await portal.call("POST", "admin/invites", {
      cookie: admin,
      body: { label: "For Coded Brother", personId: person.id },
    });
    expect(made.status).toBe(201);
    const { code } = made.json;
    expect(code).toMatch(/^[0-9A-HJKMNP-TV-Z]{4}-[0-9A-HJKMNP-TV-Z]{4}$/);
    const { rows } = await db.sql.query("select code_hash from invites");
    expect(rows).toEqual([{ code_hash: inviteCodeHash(SESSION_SECRET, code) }]);

    const first = await portal.signIn({ sub: "g-code-1", email: "coded@example.com" });
    expect(first.json.status).toBe("pending");
    const wrong = await portal.call("POST", "auth/code", {
      cookie: first.cookie,
      body: { code: "0000-0000" },
    });
    expect(wrong.status).toBe(400);
    expect(wrong.json.error.message).toBe(WRONG);

    const right = await portal.call("POST", "auth/code", {
      cookie: first.cookie,
      body: { code: code.toLowerCase() },
    });
    expect(right.status).toBe(200);
    expect(right.json).toMatchObject({
      status: "active",
      decision: "invite",
      account: { personId: person.id, verifiedVia: "invite" },
      person: { id: person.id },
    });
    const boot = await portal.call("GET", "bootstrap", { cookie: right.cookie });
    expect(boot.status).toBe(200);
    // The old cookie names the same account, which is active now.
    expect((await portal.call("GET", "auth/session", { cookie: first.cookie })).json.status).toBe(
      "active",
    );

    const second = await portal.signIn({ sub: "g-code-2", email: "late@example.com" });
    const usedUp = await portal.call("POST", "auth/code", {
      cookie: second.cookie,
      body: { code },
    });
    expect(usedUp.status).toBe(400);
    expect(usedUp.json.error.message).toBe(WRONG);

    const audit = await db.store.audit.list();
    const codes = audit.filter((entry) => entry.action === "auth.code").map((e) => e.details);
    expect(codes.reverse()).toEqual([
      { result: "failed", reason: "unknown" },
      { result: "redeemed", inviteId: made.json.invite.id, personId: person.id },
      { result: "failed", reason: "used_up" },
    ]);
    expect(JSON.stringify(audit)).not.toContain(code);
  });

  it("take one use when one account sends its code several times at once", async () => {
    const portal = await createPortal();
    const admin = await portal.admin();
    const made = await portal.call("POST", "admin/invites", {
      cookie: admin,
      body: { label: "Xi class", pledgeClass: "Xi", maxUses: 3 },
    });
    const pending = await portal.signIn({ sub: "g-code-race", email: "race@example.com" });
    const results = await Promise.all(
      Array.from({ length: 5 }, () =>
        portal.call("POST", "auth/code", {
          cookie: pending.cookie,
          body: { code: made.json.code },
        }),
      ),
    );
    expect(results.map((result) => result.status).sort()).toEqual([200, 409, 409, 409, 409]);
    const { rows } = await db.sql.query("select uses from invites");
    expect(rows).toEqual([{ uses: 1 }]);
    const audit = await db.store.audit.list();
    const redeemed = audit.filter(
      (entry) => entry.action === "auth.code" && entry.details.result === "redeemed",
    );
    expect(redeemed).toHaveLength(1);
  });

  it("take one use in all when one account's link and code arrive at once", async () => {
    const portal = await createPortal();
    const admin = await portal.admin();
    const make = (label) =>
      portal.call("POST", "admin/invites", { cookie: admin, body: { label, maxUses: 5 } });
    const [link, code] = [await make("Link"), await make("Code")];
    for (let round = 0; round < 4; round += 1) {
      const who = { sub: `g-both-${round}`, email: `both${round}@example.com` };
      const pending = await portal.signIn(who);
      expect(pending.json.status).toBe("pending");
      const [byLink, byCode] = await Promise.all([
        portal.signIn(who, link.json.token),
        portal.call("POST", "auth/code", {
          cookie: pending.cookie,
          body: { code: code.json.code },
        }),
      ]);
      expect(byLink.json.status).toBe("active");
      expect([200, 409]).toContain(byCode.status);
    }
    const { rows } = await db.sql.query("select coalesce(sum(uses), 0)::int as uses from invites");
    expect(rows[0].uses).toBe(4);
  });

  it("turn away a person-named invite's code while another account holds that person", async () => {
    const portal = await createPortal();
    const admin = await portal.admin();
    const person = await created(portal, admin, "people", {
      name: "Held Brother",
      status: "active",
      email: "held@gmail.com",
    });
    const holder = await portal.signIn({ sub: "g-held", email: "held@gmail.com" });
    expect(holder.json).toMatchObject({ decision: "roster", account: { personId: person.id } });
    const made = await portal.call("POST", "admin/invites", {
      cookie: admin,
      body: { label: "For Held Brother", personId: person.id },
    });
    const stranger = await portal.signIn({ sub: "g-stranger", email: "stranger@example.com" });
    const result = await portal.call("POST", "auth/code", {
      cookie: stranger.cookie,
      body: { code: made.json.code },
    });
    expect(result.status).toBe(400);
    expect(result.json.error.message).toBe(WRONG);
    const linked = await portal.signIn(
      { sub: "g-stranger", email: "stranger@example.com" },
      made.json.token,
    );
    expect(linked.json).toMatchObject({ status: "pending", decision: "pending" });
    const { rows } = await db.sql.query("select uses from invites");
    expect(rows).toEqual([{ uses: 0 }]);
  });

  it("stops an account after 5 tries in 15 minutes", async () => {
    const portal = await createPortal();
    const pending = await portal.signIn({ sub: "g-code-3", email: "guess@example.com" });
    const tries = [];
    for (let n = 0; n < 6; n += 1) {
      tries.push(
        await portal.call("POST", "auth/code", {
          cookie: pending.cookie,
          body: { code: `0000-000${n}` },
        }),
      );
    }
    expect(tries.map((result) => result.status)).toEqual([400, 400, 400, 400, 400, 429]);
  });
});
