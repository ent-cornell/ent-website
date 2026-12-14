// The API tests run on an in-memory store (test/helpers/memoryStore.js). These scenarios keep
// it honest: each one runs on the memory store and on the Postgres store (bothStores.js), and
// both must give the same results, refusals included (code and details).
import { describe, expect, it } from "vitest";
import { sha256Hex } from "../../lib/ids.js";
import { validateImport } from "../../lib/validate.js";
import { bothStores, id } from "./bothStores.js";
import { testDatabase } from "./helpers.js";

const db = testDatabase();
const onBothStores = bothStores(db);

describe("both stores", () => {
  it("create, read, update, delete and restore records the same way", async () => {
    const { memory, postgres } = await onBothStores(async (store, step) => {
      const [ada, bo, venture] = [id("p", 1), id("p", 2), id("v", 1)];
      await step(() =>
        store.create(
          "people",
          {
            id: ada,
            name: "Ada Example",
            status: "active",
            email: "Ada@Example.com",
            interests: ["Chess", "Climbing"],
            experience: [{ title: "Intern", org: "Example Co" }],
            sources: [{ kind: "linkedin", ref: "https://example.com/ada", asOf: "2026-12-01" }],
            enrichedFields: ["interests", "interests"],
          },
          { actor: "Seed" },
        ),
      );
      await step(() =>
        store.create("people", { id: bo, name: "Bo Example", status: "alumni", bigId: ada }),
      );
      await step(() =>
        store.create("ventures", { id: venture, name: "Example", founderIds: [bo, ada, bo] }),
      );
      await step(() =>
        store.update(
          "people",
          ada,
          { headline: "", hidden: true, gradYear: 2027, enrichedFields: [] },
          { actor: "Editor", expectedVersion: 1 },
        ),
      );
      await step(() => store.update("ventures", venture, { founderIds: [ada] }));
      await step(() => store.list("people"));
      await step(() => store.get("people", id("p", 9)));
      await step(() => store.softDelete("people", bo, { actor: "Admin" }));
      await step(() => store.get("people", bo));
      await step(() => store.get("people", bo, { includeDeleted: true }));
      await step(() => store.list("people", { includeDeleted: true }));
      await step(() => store.listDeleted());
      await step(() => store.lineage());
      await step(() => store.restore("people", bo, { actor: "Admin" }));
      await step(() => store.restore("people", bo));
      await step(() => store.lineage());
    });
    expect(memory).toEqual(postgres);
  });

  it("keep ventures' sectors, status and place on the site the same way", async () => {
    const { memory, postgres } = await onBothStores(async (store, step) => {
      const [shown, plain, imported] = [1, 2, 3].map((n) => id("v", n));
      const logo = "E".repeat(22);
      await step(() =>
        store.photos.put({
          id: logo,
          contentType: "image/png",
          bytes: Buffer.from([0x89, 0x50, 0x4e, 0x47, 4, 5]),
        }),
      );
      await step(() =>
        store.create("ventures", {
          id: shown,
          name: "Shown Labs",
          sectors: ["Fintech", "AI", "B2B"],
          status: "active",
          showOnSite: true,
          logo: `upload:${logo}`,
        }),
      );
      await step(() => store.create("ventures", { id: plain, name: "Plain Co" }));
      await step(() => store.update("ventures", plain, { sectors: ["Climate"], status: "closed" }));
      await step(() => store.update("ventures", shown, { sectors: [], showOnSite: false }));
      await step(() =>
        store.importCollections(
          validateImport({ ventures: [{ id: imported, name: "Old File", category: "Health" }] })
            .collections,
        ),
      );
      await step(() => store.list("ventures"));
      await step(() => store.photos.get(logo));
    });
    expect(memory).toEqual(postgres);
  });

  it("refuse the same writes with the same details", async () => {
    const { memory, postgres } = await onBothStores(async (store, step) => {
      const [ada, bo, cy, dee, eve] = [1, 2, 3, 4, 5].map((n) => id("p", n));
      const person = (fields) => ({ id: cy, name: "Cy", status: "active", ...fields });
      await step(() =>
        store.create("people", {
          id: ada,
          name: "Ada",
          status: "active",
          email: "ada@example.com",
          netid: "ae1",
        }),
      );
      await step(() =>
        store.create("people", { id: bo, name: "Bo", status: "active", bigId: ada }),
      );
      await step(() => store.create("people", { id: ada, name: "Again", status: "active" }));
      await step(() => store.create("people", person({ email: "ADA@example.com" })));
      await step(() => store.create("people", person({ netid: "AE1" })));
      await step(() => store.create("people", person({ id: "p_BAD" })));
      await step(() => store.create("people", { id: cy, status: "active" }));
      await step(() => store.create("people", person({ secret: 1, claimed: true })));
      await step(() => store.create("people", person({ gradYear: "2027" })));
      await step(() => store.create("people", person({ bigId: id("p", 9) })));
      await step(() => store.create("people", person({ bigId: cy })));
      await step(() => store.create("people", person({ enrichedFields: ["salary"] })));
      await step(() => store.create("ventures", { id: id("v", 1), name: "V", enrichedFields: [] }));
      await step(() => store.create("nope", { id: cy }));
      await step(() => store.create("people", "not a record"));
      await step(() => store.update("people", ada, { bigId: bo }));
      await step(() => store.update("people", ada, { bigId: ada }));
      await step(() => store.update("people", ada, {}));
      await step(() => store.update("people", ada, { name: "" }));
      await step(() => store.update("people", ada, { headline: "x" }, { expectedVersion: 5 }));
      await step(() => store.update("people", id("p", 9), { headline: "x" }));
      await step(() => store.softDelete("people", bo));
      await step(() => store.update("people", bo, { headline: "x" }));
      await step(() => store.softDelete("people", bo));
      await step(() => store.restore("people", id("p", 9)));
      await step(() => store.create("ventures", { id: id("v", 2), name: "V", founderIds: [bo] }));
      await step(() =>
        store.create("competitions", {
          id: id("pc", 1),
          name: "Pitch Night",
          placements: [{ place: "1st", ventureId: id("v", 9), personIds: [ada] }],
        }),
      );
      // A deleted person frees their email; bringing them back while it is taken is refused.
      await step(() =>
        store.create("people", { id: dee, name: "Dee", status: "active", email: "d@example.com" }),
      );
      await step(() => store.softDelete("people", dee));
      await step(() =>
        store.create("people", { id: eve, name: "Eve", status: "active", email: "D@example.com" }),
      );
      await step(() => store.restore("people", dee));
      await step(() => store.create("classes", { id: id("k", 1), name: "Xi" }));
      await step(() => store.create("classes", { id: id("k", 2), name: "xi" }));
    });
    expect(memory).toEqual(postgres);
  });

  it("match sign-ins to the roster and record reviews the same way", async () => {
    const { memory, postgres } = await onBothStores(async (store, step) => {
      const [ada, bo] = [id("p", 1), id("p", 2)];
      await step(() =>
        store.create("people", {
          id: ada,
          name: "Ada",
          status: "active",
          email: "Ada@Example.com",
          netid: "ae123",
          hidden: true,
          enrichedFields: ["headline"],
        }),
      );
      await step(() =>
        store.create("people", { id: bo, name: "Bo", status: "alumni", netid: "bo45" }),
      );
      await step(() => store.softDelete("people", bo));
      await step(() => store.people.findForSignIn({ email: " ada@example.com " }));
      await step(() => store.people.findForSignIn({ email: "x@cornell.edu", netid: "AE123" }));
      await step(() => store.people.findForSignIn({ netid: "bo45" }));
      await step(() => store.people.findForSignIn({ email: " ", netid: "" }));
      await step(() => store.people.findForSignIn());
      await step(() => store.people.setReviewed(ada, { actor: "Ada" }));
      await step(() => store.people.setReviewed(bo));
      // An email or NetID still listed as enriched is a guess: it never matches.
      const guessed = id("p", 3);
      await step(() =>
        store.create("people", {
          id: guessed,
          name: "Guessed",
          status: "active",
          email: "guess@example.com",
          netid: "gu12",
          enrichedFields: ["email", "netid"],
        }),
      );
      await step(() => store.people.findForSignIn({ email: "guess@example.com" }));
      await step(() => store.people.findForSignIn({ email: "x@cornell.edu", netid: "gu12" }));
      await step(() => store.people.setReviewed(guessed));
      await step(() => store.people.findForSignIn({ email: "guess@example.com" }));
    });
    expect(memory).toEqual(postgres);
  });

  it("create and link profiles the same way", async () => {
    const { memory, postgres } = await onBothStores(async (store, step) => {
      const [own, other, later] = [id("p", 1), id("p", 2), id("p", 3)];
      const account = (sub) =>
        store.accounts.create({ googleSub: sub, email: `${sub}@example.com`, emailVerified: true });
      const first = await step(() => account("g1"));
      const second = await step(() => account("g2"));
      await step(() => store.create("people", { id: other, name: "Other", status: "active" }));
      await step(() => store.create("people", { id: later, name: "Later", status: "alumni" }));
      const profile = { id: own, name: "Own", status: "new_member", enrichedFields: ["headline"] };
      await step(() => store.accounts.createProfile(first.id, profile, { actor: "Own" }));
      await step(() =>
        store.accounts.createProfile(first.id, { id: id("p", 4), name: "Twice", status: "active" }),
      );
      await step(() => store.accounts.createProfile(second.id, { id: id("p", 5), status: "x" }));
      await step(() => store.accounts.createProfile(second.id, { ...profile, name: "Copy" }));
      await step(() => store.accounts.createProfile("a_zzzzzzzzzz", { id: id("p", 6) }));
      await step(() => store.accounts.get(second.id));
      await step(() => store.list("people"));
      await step(() => store.accounts.linkPerson(first.id, other));
      await step(() => store.accounts.linkPerson(first.id, own));
      await step(() => store.accounts.linkPerson(first.id, other, { replace: true }));
      await step(() => store.softDelete("people", other));
      await step(() => store.accounts.linkPerson(first.id, later));
      await step(() => store.accounts.linkPerson(first.id, null));
      await step(() => store.accounts.linkPerson(second.id, own));
    });
    expect(memory).toEqual(postgres);
  });

  it("keep accounts the same way", async () => {
    const { memory, postgres } = await onBothStores(async (store, step) => {
      const person = id("p", 1);
      const base = { googleSub: "g2", email: "b@example.com", emailVerified: true };
      await step(() => store.create("people", { id: person, name: "Linked", status: "active" }));
      const first = await step(() =>
        store.accounts.create({ googleSub: "g1", email: "a@example.com", emailVerified: true }),
      );
      await step(() => store.accounts.create({ ...base, googleSub: "g1" }));
      await step(() => store.accounts.create({ ...base, email: "" }));
      await step(() => store.accounts.create({ ...base, emailVerified: "yes" }));
      await step(() => store.accounts.create({ ...base, role: "owner" }));
      await step(() => store.accounts.create({ ...base, verifiedVia: "magic" }));
      await step(() => store.accounts.create({ ...base, token: "x" }));
      await step(() => store.accounts.create({ ...base, personId: id("p", 9) }));
      await step(() => store.accounts.create({ ...base, id: "a_BAD" }));
      const second = await step(() =>
        store.accounts.create({
          ...base,
          personId: person,
          status: "active",
          verifiedVia: "admin",
        }),
      );
      await step(() => store.get("people", person));
      await step(() => store.accounts.update(first.id, { name: null }));
      await step(() => store.accounts.update(first.id, { name: "A" }, { expectedVersion: 1 }));
      await step(() =>
        store.accounts.update(first.id, { status: "active" }, { expectedVersion: 1 }),
      );
      await step(() => store.accounts.update(first.id, { googleSub: "g9" }));
      await step(() => store.accounts.update(first.id, { role: null }));
      await step(() => store.accounts.update(first.id, {}));
      await step(() => store.accounts.update("a_zzzzzzzzzz", { name: "x" }));
      await step(() => store.accounts.linkPerson(first.id, person));
      await step(() => store.accounts.linkPerson("a_zzzzzzzzzz", null));
      await step(() => store.accounts.touchLogin(first.id));
      await step(() => store.accounts.touchLogin("a_zzzzzzzzzz"));
      await step(() => store.accounts.list({ status: "active" }));
      await step(() => store.accounts.list());
      await step(() => store.accounts.getByPersonId(person));
      await step(() => store.accounts.findByGoogleSub("g2"));
      await step(() => store.accounts.get("a_zzzzzzzzzz"));
      await step(() => store.accounts.linkPerson(second.id, null));
      await step(() => store.get("people", person));
      await step(() => store.accounts.linkPerson(first.id, person));
      await step(() => store.get("people", person));
    });
    expect(memory).toEqual(postgres);
  });

  it("issue, use and revoke invites the same way", async () => {
    const { memory, postgres } = await onBothStores(async (store, step) => {
      const person = id("p", 1);
      const [hash, other] = [sha256Hex("token one"), sha256Hex("token two")];
      const future = new Date(Date.now() + 86_400_000).toISOString();
      const past = new Date(Date.now() - 60_000).toISOString();
      const fields = { tokenHash: other, label: "Other", expiresAt: future };
      await step(() => store.create("people", { id: person, name: "Invited", status: "active" }));
      const admin = await step(() =>
        store.accounts.create({
          googleSub: "g-admin",
          email: "admin@example.com",
          emailVerified: true,
          role: "admin",
          status: "active",
        }),
      );
      const invite = await step(() =>
        store.invites.create({
          tokenHash: hash,
          label: "Xi class",
          pledgeClass: "Xi",
          personId: person,
          maxUses: 2,
          expiresAt: future,
          createdBy: "Admin",
        }),
      );
      await step(() => store.invites.create({ ...fields, tokenHash: hash }));
      await step(() => store.invites.create({ ...fields, tokenHash: "not hex" }));
      await step(() => store.invites.create({ ...fields, label: " " }));
      await step(() => store.invites.create({ ...fields, maxUses: 501 }));
      await step(() => store.invites.create({ ...fields, maxUses: 1.5 }));
      await step(() => store.invites.create({ ...fields, role: "owner" }));
      await step(() => store.invites.create({ ...fields, role: null }));
      await step(() => store.invites.create({ ...fields, expiresAt: "soon" }));
      await step(() => store.invites.create({ ...fields, personId: id("p", 9) }));
      await step(() => store.invites.create({ ...fields, pledgeClass: 7 }));
      await step(() => store.invites.create({ ...fields, secret: 1 }));
      await step(() => store.invites.create({ ...fields, expiresAt: past }));
      await step(() => store.invites.consume(other));
      await step(() => store.invites.consume(hash));
      await step(() => store.invites.consume(hash));
      await step(() => store.invites.consume(hash));
      await step(() => store.invites.findByTokenHash(hash));
      await step(() => store.invites.findByTokenHash("0".repeat(64)));
      await step(() => store.invites.list());
      await step(() => store.invites.revoke(invite.id));
      await step(() => store.invites.revoke(invite.id));
      await step(() => store.invites.revoke("inv_zzzzzzzzzz"));
      // An admin's open invites go with them; used up and revoked ones stay as they are.
      const made = (token, extra = {}) =>
        store.invites.create({
          ...fields,
          tokenHash: sha256Hex(token),
          createdByAccountId: admin.id,
          ...extra,
        });
      await step(() => made("open one"));
      await step(() => made("open two", { role: "admin", personId: person }));
      const usedUp = await step(() => made("used up"));
      await step(() => store.invites.consume(sha256Hex("used up")));
      await step(() => made("orphan", { createdByAccountId: "a_zzzzzzzzzz" }));
      await step(() => store.invites.revokeCreatedBy(admin.id));
      await step(() => store.invites.revokeCreatedBy(admin.id));
      await step(() => store.invites.findByTokenHash(sha256Hex("open two")));
      await step(() => store.invites.list().then((list) => list.find((i) => i.id === usedUp.id)));
    });
    expect(memory).toEqual(postgres);
  });

  it("give invites codes and use them by code the same way", async () => {
    const { memory, postgres } = await onBothStores(async (store, step) => {
      const person = id("p", 1);
      const future = new Date(Date.now() + 86_400_000).toISOString();
      const past = new Date(Date.now() - 60_000).toISOString();
      const code = (name) => sha256Hex(`code ${name}`);
      const invite = (name, extra = {}) =>
        store.invites.create({
          tokenHash: sha256Hex(`token ${name}`),
          codeHash: code(name),
          label: name,
          maxUses: 2,
          expiresAt: future,
          ...extra,
        });
      await step(() => store.create("people", { id: person, name: "Invited", status: "active" }));
      await step(() => invite("class", { pledgeClass: "Xi" }));
      await step(() => invite("person", { personId: person, maxUses: 1 }));
      await step(() => invite("expired", { expiresAt: past }));
      const revoked = await step(() => invite("revoked"));
      await step(() => store.invites.revoke(revoked.id));
      await step(() => invite("no code", { codeHash: null }));
      // Refusals: a code another invite has, a code on an admin invite, a hash that isn't hex.
      await step(() => invite("again", { codeHash: code("class") }));
      await step(() => invite("admin", { role: "admin", personId: person, maxUses: 1 }));
      await step(() => invite("bad", { codeHash: "not hex" }));
      await step(() => invite("number", { codeHash: 7 }));

      await step(() => store.invites.findByCodeHash(code("class")));
      await step(() => store.invites.findByCodeHash(code("admin")));
      await step(() => store.invites.findByCodeHash(code("unknown")));
      await step(() => store.invites.consumeByCode(code("class")));
      // The link and the code share the uses.
      await step(() => store.invites.consume(sha256Hex("token class")));
      await step(() => store.invites.consumeByCode(code("class")));
      await step(() => store.invites.consumeByCode(code("person")));
      await step(() => store.invites.consumeByCode(code("person")));
      await step(() => store.invites.consumeByCode(code("expired")));
      await step(() => store.invites.consumeByCode(code("revoked")));
      await step(() => store.invites.consumeByCode(code("unknown")));
      await step(() => store.invites.consumeByCode(null));
      // Redeeming for an account: only a pending one takes a use and becomes active.
      const account = (n, status) =>
        store.accounts.create({
          googleSub: `g-redeem-${n}`,
          email: `redeem${n}@example.com`,
          emailVerified: true,
          status,
        });
      const waiting = await step(() => account(1, "pending"));
      const off = await step(() => account(2, "disabled"));
      const unlucky = await step(() => account(3, "pending"));
      const fresh = await step(() =>
        invite("redeem", { pledgeClass: "Omicron", codeHash: code("redeem") }),
      );
      await step(() => store.invites.redeemCode(code("redeem"), off.id));
      await step(() => store.invites.redeemCode(code("redeem"), "a_missing000"));
      await step(() => store.invites.redeemCode(code("expired"), unlucky.id));
      await step(() => store.invites.redeemCode(code("redeem"), waiting.id));
      await step(() => store.invites.redeemCode(code("redeem"), waiting.id));
      await step(() => store.accounts.get(waiting.id));
      await step(() => store.accounts.get(unlucky.id));
      await step(() => store.invites.findByCodeHash(code("redeem")).then((i) => i.uses));
      expect(fresh.maxUses).toBe(2);
      await step(() => store.invites.list());
    });
    expect(memory).toEqual(postgres);
  });

  it("keep settings, the audit log, photos and rate limits the same way", async () => {
    const { memory, postgres } = await onBothStores(async (store, step) => {
      await step(() => store.settings.get());
      await step(() => store.settings.set({ announcement: "Chapter at 7" }, { actor: "Admin" }));
      await step(() => store.settings.set({ announcement: "", passwordHash: "scrypt:x" }));
      await step(() => store.settings.set({ sessionEpoch: -1 }));
      await step(() => store.settings.set({ passwordHash: 5 }));
      await step(() => store.settings.set({ theme: "dark" }));
      await step(() => store.settings.bumpEpoch({ actor: "Admin" }));
      await step(() => store.settings.bumpEpoch());
      await step(() => store.settings.get());
      await step(() => store.settings.rotatePassword("brother", "scrypt:new", { actor: "Admin" }));
      await step(() => store.settings.rotatePassword("admin", "scrypt:admin"));
      await step(() => store.settings.rotatePassword("constructor", "scrypt:x"));
      await step(() => store.settings.rotatePassword("brother", ""));
      await step(() => store.settings.get());

      await step(() =>
        store.audit.append({
          action: "record.update",
          actor: "Admin",
          details: { changed: ["x"] },
        }),
      );
      await step(() => store.audit.append({ action: "auth.login", ipHash: "abc" }));
      await step(() => store.audit.append({ action: "" }));
      await step(() => store.audit.append({ action: "x", details: "text" }));
      await step(() => store.audit.append({ action: "x", actor: 5 }));
      await step(() => store.audit.append({ action: "x", ip: "203.0.113.7" }));
      await step(() => store.audit.list());
      await step(() => store.audit.list({ limit: 1 }));
      await step(() => store.audit.list({ beforeId: 2 }));
      await step(() => store.audit.list({ beforeId: "two" }));

      const photo = "A".repeat(22);
      const bytes = Buffer.from([0x89, 0x50, 0x4e, 0x47, 1, 2, 3]);
      await step(() =>
        store.photos.put({ id: photo, contentType: "image/png", bytes, createdBy: "Admin" }),
      );
      await step(() => store.photos.put({ id: photo, contentType: "image/png", bytes }));
      await step(() => store.photos.put({ id: "B".repeat(22), contentType: "image/gif", bytes }));
      await step(() => store.photos.put({ id: "B".repeat(22), bytes }));
      await step(() => store.photos.put({ id: "short", contentType: "image/png", bytes }));
      await step(() =>
        store.photos.put({ id: "C".repeat(22), contentType: "image/png", bytes: "x" }),
      );
      await step(() =>
        store.photos.put({ id: "C".repeat(22), contentType: "image/png", bytes: Buffer.alloc(0) }),
      );
      await step(() => store.photos.get(photo));
      await step(() => store.photos.get("D".repeat(22)));
      await step(() => store.photos.prune());
      const uploader = await step(() =>
        store.accounts.create({ googleSub: "g-up", email: "up@example.com", emailVerified: true }),
      );
      await step(() => store.photos.recentUploads(uploader.id));
      for (const [letter, account] of [
        ["E", uploader.id],
        ["F", uploader.id],
        ["G", "a_zzzzzzzzzz"],
      ]) {
        await step(() =>
          store.photos.put({
            id: letter.repeat(22),
            contentType: "image/png",
            bytes,
            createdByAccountId: account,
          }),
        );
      }
      await step(() => store.photos.recentUploads(uploader.id));

      const options = { windowSeconds: 900, max: 2 };
      const windows = new Map();
      // Window ids differ between the stores (the memory clock is fake), so only their shape
      // is compared; refunds reuse each store's own.
      const hit = async (key) => {
        const result = await store.rateLimit.hit(key, options);
        windows.set(key, result.window);
        return {
          ...result,
          retryAfterSeconds: result.retryAfterSeconds > 0,
          window: /^\d+$/.test(result.window),
        };
      };
      const refund = (key) => store.rateLimit.refund(key, windows.get(key) ?? "0");
      for (let round = 0; round < 3; round += 1) await step(() => hit("login:k"));
      await step(() => refund("login:k"));
      await step(() => hit("login:k"));
      for (let round = 0; round < 5; round += 1) await refund("login:k");
      await step(() => hit("login:k"));
      await step(() => store.rateLimit.clear("login:k"));
      await step(() => hit("login:k"));
      await step(() => refund("login:none"));
      await step(() => store.rateLimit.refund("login:k"));
      await step(() => store.rateLimit.refund("login:k", "not a window"));
      await step(() => store.rateLimit.hit("login:k", { windowSeconds: 0, max: 1 }));
      await step(() => store.rateLimit.hit("login:k", { windowSeconds: 86_401, max: 1 }));
      await step(() => store.rateLimit.hit("login:k", { windowSeconds: 60 }));
    });
    expect(memory).toEqual(postgres);
  });

  it("import and export the same way, refusals rolling everything back", async () => {
    const { memory, postgres } = await onBothStores(async (store, step) => {
      const [ada, bo, cy, old] = [1, 2, 3, 4].map((n) => id("p", n));
      const [venture, other] = [id("v", 1), id("v", 2)];
      await step(() =>
        store.importCollections(
          {
            people: [
              { id: ada, name: "Ada", status: "active", bigId: bo },
              { id: bo, name: "Bo", status: "alumni", email: "bo@example.com" },
            ],
            ventures: [{ id: venture, name: "Example", founderIds: [ada, bo] }],
          },
          { actor: "Import" },
        ),
      );
      await step(() =>
        store.importCollections({
          people: [{ id: bo, headline: "Partial", enrichedFields: ["headline"] }],
        }),
      );
      await step(() => store.get("people", bo));
      await step(() => store.importCollections({ people: [{ id: cy, headline: "No name" }] }));
      await step(() =>
        store.importCollections({
          people: [
            { id: ada, bigId: bo },
            { id: bo, bigId: ada },
          ],
        }),
      );
      await step(() =>
        store.importCollections({
          ventures: [{ id: other, name: "Orphan", founderIds: [id("p", 9)] }],
        }),
      );
      await step(() => store.importCollections({ members: [] }));
      await step(() => store.importCollections({ people: [{ id: "p_BAD", name: "Bad" }] }));
      await step(() =>
        store.importCollections({
          people: [{ id: cy, name: "Twin", status: "active", email: "BO@example.com" }],
        }),
      );
      await step(() =>
        store.importCollections({
          people: [
            {
              id: old,
              name: "Old Member",
              status: "alumni",
              createdAt: "2025-01-01T00:00:00.000Z",
              createdBy: "Old Admin",
              deletedAt: "2026-01-01T00:00:00.000Z",
              reviewedAt: null,
              updatedAt: "2026-01-01T00:00:00.000Z",
              version: 7,
              claimed: false,
            },
          ],
        }),
      );
      // A record deleted here stays deleted and unchanged; one that exists keeps its creation
      // and review, whatever the file says.
      await step(() =>
        store.importCollections({ people: [{ id: old, name: "Back Again", status: "active" }] }),
      );
      await step(() => store.get("people", old, { includeDeleted: true }));
      await step(() =>
        store.importCollections({
          people: [
            {
              id: ada,
              headline: "Updated",
              createdAt: "2020-01-01T00:00:00.000Z",
              createdBy: "Someone Else",
              reviewedAt: "2020-01-01T00:00:00.000Z",
            },
          ],
        }),
      );
      await step(() => store.get("people", ada));
      await step(() =>
        store.importCollections({
          people: [{ id: id("p", 5), name: "Proto", status: "active", constructor: "x" }],
        }),
      );
      await step(() => store.exportAll());
    });
    expect(memory).toEqual(postgres);
  });
  it("keep the links and authors a writer can't see the same way", async () => {
    const { memory, postgres } = await onBothStores(async (store, step) => {
      const [ann, bo, cy, dee, own] = [1, 2, 3, 4, 5].map((n) => id("p", n));
      const [venture, contest] = [id("v", 1), id("pc", 1)];
      const seen = new Set([ann, dee]);
      const author = { actor: "Dee", actorPersonId: dee };
      const member = { ...author, seesPerson: (person) => seen.has(person) };
      for (const [person, name] of [
        [ann, "Ann"],
        [bo, "Bo"],
        [cy, "Cy"],
        [dee, "Dee"],
      ]) {
        await step(() => store.create("people", { id: person, name, status: "active" }));
      }
      await step(() =>
        store.create("ventures", { id: venture, name: "V", founderIds: [ann, bo, cy] }, author),
      );
      await step(() =>
        store.create("competitions", {
          id: contest,
          name: "Pitch Night",
          placements: [
            { place: "1st", personIds: [bo, ann] },
            { place: "1st", personIds: [cy] },
            { place: "2nd", personIds: [bo] },
          ],
        }),
      );
      await step(() => store.update("people", dee, { bigId: bo }));
      await step(() => store.update("people", bo, { hidden: true }));
      await step(() => store.softDelete("people", cy, { actor: "Admin" }));
      await step(() => store.people.visibility());
      // Refused as unknown: a hidden or deleted person, even one already stored.
      await step(() => store.update("ventures", venture, { founderIds: [ann, bo] }, member));
      await step(() => store.update("ventures", venture, { founderIds: [cy] }, member));
      await step(() => store.update("ventures", venture, { founderIds: [id("p", 9)] }, member));
      await step(() =>
        store.create("ventures", { id: id("v", 2), name: "W", founderIds: [bo] }, member),
      );
      // Kept: what the writer can't see stays next to what they send.
      await step(() => store.update("ventures", venture, { founderIds: [dee] }, member));
      await step(() => store.update("people", dee, { bigId: null }, member));
      await step(() =>
        store.update(
          "competitions",
          contest,
          {
            placements: [
              { place: "2nd", personIds: [ann] },
              { place: "1st", personIds: [] },
              { place: "3rd", personIds: [dee] },
            ],
          },
          member,
        ),
      );
      await step(() => store.softDelete("ventures", venture, member));
      await step(() => store.restore("ventures", venture, member));
      await step(() => store.people.setReviewed(dee, member));
      const account = await step(() =>
        store.accounts.create({ googleSub: "g1", email: "g1@example.com", emailVerified: true }),
      );
      const profile = { ...member, actorPersonId: own };
      await step(() =>
        store.accounts.createProfile(
          account.id,
          { id: own, name: "Own", status: "active", bigId: bo },
          profile,
        ),
      );
      await step(() =>
        store.accounts.createProfile(
          account.id,
          { id: own, name: "Own", status: "active" },
          profile,
        ),
      );
      // An import keeps the author's person with the author's name, never alone.
      const resource = (n, fields) => ({
        id: id("r", n),
        title: "Deck",
        category: "templates",
        ...fields,
      });
      await step(() =>
        store.importCollections(
          {
            resources: [
              resource(1, { createdBy: "Dee", createdByPersonId: dee, updatedByPersonId: dee }),
              resource(2, { createdByPersonId: dee }),
            ],
          },
          { actor: "Importer" },
        ),
      );
      await step(() =>
        store.importCollections({
          resources: [resource(3, { createdBy: "X", createdByPersonId: "x" })],
        }),
      );
      await step(() => store.exportAll());
    });
    expect(memory).toEqual(postgres);
    // And what both did is what the rule says.
    const at = (step) => postgres[step];
    for (const [step, ids] of [
      [10, [id("p", 2)]],
      [11, [id("p", 3)]],
      [12, [id("p", 9)]],
    ]) {
      expect(at(step)).toEqual({ error: "invalid_ref", details: { field: "founderIds", ids } });
    }
    expect(at(14).founderIds).toEqual([id("p", 4), id("p", 2), id("p", 3)]);
    expect(at(15).bigId).toBe(id("p", 2));
    expect(at(16).placements.map((row) => row.personIds)).toEqual([
      [id("p", 1), id("p", 2)],
      [id("p", 3)],
      [id("p", 4)],
    ]);
    expect(at(22).person).toMatchObject({ createdByPersonId: id("p", 5) });
  });

  it("find authors through their accounts and check hidden flags at write time the same way", async () => {
    const { memory, postgres } = await onBothStores(async (store, step) => {
      const [ann, own] = [id("p", 1), id("p", 2)];
      const resource = (n, fields = {}) => ({
        id: id("r", n),
        title: "Deck",
        category: "templates",
        ...fields,
      });
      await step(() => store.create("people", { id: ann, name: "Ann", status: "active" }));
      await step(() => store.create("people", { id: own, name: "Own", status: "active" }));
      const account = await step(() =>
        store.accounts.create({ googleSub: "g1", email: "g1@example.com", emailVerified: true }),
      );
      // Written before the account has a profile: the author is found once it has one.
      const author = { actor: "Nia Google", actorAccountId: account.id };
      await step(() => store.create("resources", resource(1), author));
      await step(() => store.update("resources", id("r", 1), { title: "Deck 2" }, author));
      await step(() => store.accounts.linkPerson(account.id, own));
      await step(() => store.get("resources", id("r", 1)));
      await step(() => store.softDelete("people", own, { actor: "Admin" }));
      await step(() => store.softDelete("resources", id("r", 1), author));
      await step(() => store.restore("resources", id("r", 1), author));
      await step(() => store.listDeleted());
      // An import by a member is theirs, except a createdBy the file names.
      const importer = { actor: "Ann", actorPersonId: ann, actorAccountId: account.id };
      await step(() =>
        store.importCollections(
          {
            resources: [
              resource(2),
              resource(3, { createdBy: "Old Author" }),
              resource(1, { title: "Deck 3" }),
            ],
          },
          importer,
        ),
      );
      await step(() => store.list("resources"));
      // A view read before Ann was hidden doesn't let a member link her.
      await step(() => store.update("people", ann, { hidden: true }));
      const stale = { actor: "Own", actorPersonId: own, seesPerson: () => true };
      await step(() =>
        store.create("ventures", { id: id("v", 1), name: "V", founderIds: [ann] }, stale),
      );
      const self = { actor: "Ann", actorPersonId: ann, seesPerson: () => true };
      await step(() =>
        store.create("ventures", { id: id("v", 2), name: "W", founderIds: [ann] }, self),
      );
      // Photos for a viewer who isn't an admin.
      const bytes = new Uint8Array([0x89, 0x50, 0x4e, 0x47]);
      const photo = (n) => `${String(n).repeat(22)}`;
      await step(() => store.photos.put({ id: photo(1), contentType: "image/png", bytes }));
      await step(() => store.update("people", ann, { photo: `upload:${photo(1)}` }));
      await step(() => store.photos.get(photo(1), { personId: null, accountId: null }));
      await step(() => store.photos.get(photo(1), { personId: ann, accountId: null }));
      // Linked as a logo too, Ann's photo stays withheld while she is hidden or deleted.
      const visitor = { personId: null, accountId: null };
      await step(() =>
        store.create("ventures", { id: id("v", 3), name: "X", logo: `upload:${photo(1)}` }),
      );
      await step(() => store.photos.get(photo(1), visitor));
      await step(() => store.update("people", ann, { hidden: false }));
      await step(() => store.photos.get(photo(1), visitor));
      await step(() => store.softDelete("people", ann, { actor: "Admin" }));
      await step(() => store.photos.get(photo(1), visitor));
      await step(() => store.photos.get(photo(1), { personId: ann, accountId: null }));
      await step(() => store.exportAll());
    });
    expect(memory).toEqual(postgres);
    const at = (step) => postgres[step];
    expect(at(4)).toMatchObject({ createdBy: "Nia Google", createdByPersonId: null });
    expect(at(6)).toMatchObject({ createdByPersonId: id("p", 2), updatedByPersonId: id("p", 2) });
    const imported = Object.fromEntries(at(12).map((record) => [record.id, record]));
    expect(imported[id("r", 2)]).toMatchObject({ createdByPersonId: id("p", 1) });
    expect(imported[id("r", 3)]).toMatchObject({
      createdBy: "Old Author",
      createdByPersonId: null,
      updatedByPersonId: id("p", 1),
    });
    expect(at(14)).toEqual({
      error: "invalid_ref",
      details: { field: "founderIds", ids: [id("p", 1)] },
    });
    expect(at(15).founderIds).toEqual([id("p", 1)]);
    expect(at(18)).toBeNull();
    expect(at(19)).toMatchObject({ contentType: "image/png" });
    expect([at(21), at(23), at(25), at(26)]).toEqual([
      null,
      expect.objectContaining({ contentType: "image/png" }),
      null,
      null,
    ]);
  });
});
