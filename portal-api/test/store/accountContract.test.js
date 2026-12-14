// The account and invite methods that let people in and move accounts, on the in-memory store
// and on Postgres (bothStores.js): both must give the same results, refusals included. Split
// from contract.test.js, which runs the same way.
import { describe, expect, it } from "vitest";
import { sha256Hex } from "../../lib/ids.js";
import { bothStores, id } from "./bothStores.js";
import { testDatabase } from "./helpers.js";

const db = testDatabase();
const onBothStores = bothStores(db);

describe("both stores", () => {
  it("let accounts in from the roster and by invite links only while pending, the same way", async () => {
    const { memory, postgres } = await onBothStores(async (store, step) => {
      const [free, held, gone] = [id("p", 1), id("p", 2), id("p", 3)];
      for (const person of [free, held, gone]) {
        await step(() => store.create("people", { id: person, name: "Roster", status: "active" }));
      }
      await step(() => store.softDelete("people", gone));
      const account = (n, extra = {}) =>
        store.accounts.create({
          googleSub: `g-roster-${n}`,
          email: `roster${n}@example.com`,
          emailVerified: true,
          ...extra,
        });
      const holder = await step(() => account(1, { personId: held, status: "active" }));
      const waiting = await step(() => account(2));
      const off = await step(() => account(3, { status: "disabled" }));
      const via = { verifiedVia: "roster_email" };
      await step(() => store.accounts.activateFromRoster(off.id, { personId: free, ...via }));
      await step(() =>
        store.accounts.activateFromRoster("a_missing000", { personId: free, ...via }),
      );
      await step(() => store.accounts.activateFromRoster(waiting.id, { personId: held, ...via }));
      await step(() => store.accounts.activateFromRoster(waiting.id, { personId: gone, ...via }));
      await step(() => store.accounts.activateFromRoster(waiting.id, { personId: free, ...via }));
      await step(() => store.accounts.activateFromRoster(waiting.id, { personId: free, ...via }));
      await step(() => store.accounts.activateFromRoster(holder.id, { personId: free, ...via }));

      const future = new Date(Date.now() + 86_400_000).toISOString();
      const token = (name) => sha256Hex(`link ${name}`);
      const invite = (name, extra = {}) =>
        store.invites.create({
          tokenHash: token(name),
          codeHash: sha256Hex(`code ${name}`),
          label: name,
          maxUses: 3,
          expiresAt: future,
          ...extra,
        });
      const third = id("p", 4);
      await step(() => store.create("people", { id: third, name: "Named", status: "active" }));
      await step(() => invite("class", { pledgeClass: "Xi" }));
      await step(() => invite("taken", { personId: held }));
      await step(() => invite("named", { personId: third }));
      await step(() => invite("admin", { role: "admin", personId: third, codeHash: null }));
      const linkless = await step(() => account(4));
      const named = await step(() => account(5));
      const own = id("p", 5);
      await step(() => store.create("people", { id: own, name: "Own", status: "active" }));
      const prelinked = await step(() => account(6, { personId: own }));
      await step(() => store.invites.redeemLink(token("taken"), linkless.id));
      await step(() => store.invites.redeemCode(sha256Hex("code taken"), linkless.id));
      await step(() => store.invites.redeemLink(token("class"), off.id));
      await step(() => store.invites.redeemLink(token("class"), "a_missing000"));
      await step(() => store.invites.redeemLink(token("unknown"), linkless.id));
      await step(() => store.invites.redeemLink(token("class"), linkless.id));
      await step(() => store.invites.redeemLink(token("class"), linkless.id));
      await step(() => store.invites.redeemCode(sha256Hex("code named"), named.id));
      // A pending account an admin linked already keeps that link.
      await step(() => store.invites.redeemLink(token("admin"), prelinked.id));
      await step(() => store.accounts.list());
      await step(() => store.invites.list());
    });
    expect(memory).toEqual(postgres);
  });

  it("move accounts to another Google account and profiles to another account the same way", async () => {
    const { memory, postgres } = await onBothStores(async (store, step) => {
      const [person, other, gone] = [id("p", 1), id("p", 2), id("p", 3)];
      for (const each of [person, other, gone]) {
        await step(() => store.create("people", { id: each, name: "Mover", status: "active" }));
      }
      const account = (n, extra = {}) =>
        store.accounts.create({
          googleSub: `g-move-${n}`,
          email: `move${n}@example.com`,
          emailVerified: true,
          status: "active",
          ...extra,
        });
      const member = await step(() => account(1, { personId: person, name: "Old Name" }));
      const waiting = await step(() => account(2, { status: "pending" }));
      const off = await step(() => account(3, { status: "disabled" }));
      const holder = await step(() => account(4, { personId: other }));
      const fresh = { googleSub: "g-new", email: "new@example.com", name: "New Name" };
      await step(() => store.accounts.switchGoogle(member.id, { ...fresh, googleSub: "g-move-1" }));
      await step(() => store.accounts.switchGoogle(member.id, { ...fresh, googleSub: "g-move-2" }));
      await step(() => store.accounts.switchGoogle(waiting.id, fresh));
      await step(() => store.accounts.switchGoogle(off.id, fresh));
      await step(() => store.accounts.switchGoogle("a_missing000", fresh));
      await step(() => store.accounts.switchGoogle(member.id, { ...fresh, token: "x" }));
      await step(() => store.accounts.switchGoogle(member.id, { email: "x@example.com" }));
      await step(() => store.accounts.switchGoogle(member.id, fresh));
      await step(() => store.accounts.findByGoogleSub("g-move-1"));
      await step(() => store.accounts.findByGoogleSub("g-new"));
      // A sign-in's refresh only lands while the account still has the Google ID it was found by.
      const refresh = { email: "stale@example.com", name: "Stale Name" };
      await step(() =>
        store.accounts.update(member.id, refresh, { expectedGoogleSub: "g-move-1" }),
      );
      await step(() => store.accounts.update(member.id, refresh, { expectedGoogleSub: "g-new" }));
      await step(() => store.accounts.get(member.id));

      const move = (fromAccountId, toAccountId, personId) =>
        store.accounts.moveProfile({ fromAccountId, toAccountId, personId });
      await step(() => move(member.id, member.id, person));
      await step(() => move("a_missing000", waiting.id, person));
      await step(() => move(member.id, "a_missing000", person));
      await step(() => move(member.id, waiting.id, other));
      await step(() => move(member.id, off.id, person));
      await step(() => move(member.id, holder.id, person));
      await step(() => move(member.id, waiting.id, person));
      await step(() => move(member.id, waiting.id, person));
      await step(() => store.get("people", person));
      // A link to a deleted person counts as none: the profile replaces it.
      const stale = await step(() => account(5, { personId: gone }));
      await step(() => store.softDelete("people", gone));
      await step(() => move(holder.id, stale.id, other));
      await step(() => store.accounts.list());
    });
    expect(memory).toEqual(postgres);
  });
});
