// Ventures belong to their founders, and two live ventures can't share a name. For everyone but
// admins, a venture with founders the writer can see changes only by one of them, one with none
// they can see by any member (who may claim it), and a write may leave a venture on show on
// entcornell.com only when the writer is among its founders. Founders the writer can't see
// (hidden, deleted) count as absent, so no answer gives them away. All names here are made up.
import { describe, expect, it } from "vitest";
import { approvalNameKey, ventureNameKey } from "../../lib/schema.js";
import { ADMIN_PASSWORD, BROTHER_PASSWORD, createTestApp } from "../helpers/app.js";
import { createMemoryStore } from "../helpers/memoryStore.js";

const FOUNDERS_ONLY = {
  error: {
    code: "forbidden",
    message: "Only this venture's founders or an admin can change it.",
  },
};
const SHOW_FOUNDERS_ONLY = {
  error: {
    code: "forbidden",
    message:
      "Only a founder can show a venture on entcornell.com. Add yourself as a founder first.",
    fields: { showOnSite: "founders only" },
  },
};
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13]);
const NAME_TAKEN = {
  error: {
    code: "conflict",
    message: "A venture with that name is already listed.",
    fields: { name: "already listed" },
  },
};

// Fran founded Fran Labs; Gus is another member; Nell's account has no profile; Hal is a member
// whose profile is hidden and who founded Quiet Labs alone; Orphan Co has no founders.
async function world({ store } = {}) {
  const app = await createTestApp({ store });
  const fran = await app.member({ person: { name: "Fran Founder" } });
  const gus = await app.member({ person: { name: "Gus Member" } });
  const hal = await app.member({ person: { name: "Hal Hidden", hidden: true } });
  const nellAccount = await app.addAccount({ name: "Nell Noprofile" });
  const nell = {
    account: nellAccount,
    cookie: await app.sessionCookie({ accountId: nellAccount.id }),
  };
  const admin = await app.adminAccount({ person: { name: "Ada Admin" } });
  const adminPassword = await app.login(ADMIN_PASSWORD);
  const brother = await app.login(BROTHER_PASSWORD);
  const add = (fields) => app.addRecord("ventures", fields);
  return {
    app,
    fran,
    gus,
    hal,
    nell,
    admin,
    adminPassword,
    brother,
    franLabs: await add({ name: "Fran Labs", founderIds: [fran.person.id] }),
    quiet: await add({ name: "Quiet Labs", founderIds: [hal.person.id] }),
    orphan: await add({ name: "Orphan Co" }),
  };
}

const patch = (w, cookie, venture, body, headers) =>
  w.app.call("PATCH", `ventures/${venture.id ?? venture}`, { cookie, body, headers });

const stored = (w, venture) => w.app.store.get("ventures", venture.id ?? venture);

describe("changing a venture", () => {
  it("is open to its founders, field by field", async () => {
    const w = await world();
    const cookie = w.fran.cookie;
    for (const body of [
      { tagline: "Tools for founders" },
      { sectors: ["fintech"], status: "active", hiring: true },
      { showOnSite: true },
      { showOnSite: false },
      { founderIds: [w.fran.person.id, w.gus.person.id] },
    ]) {
      const result = await patch(w, cookie, w.franLabs, body);
      expect([body, result.status]).toEqual([body, 200]);
    }
    expect(await stored(w, w.franLabs)).toMatchObject({
      tagline: "Tools for founders",
      showOnSite: false,
      founderIds: [w.fran.person.id, w.gus.person.id],
    });
    // Gus is a founder now, so he may change it too.
    expect((await patch(w, w.gus.cookie, w.franLabs, { funding: "Pre-seed" })).status).toBe(200);
  });

  it("is refused to a member who isn't a founder, whatever they send", async () => {
    const w = await world();
    const before = await stored(w, w.franLabs);
    for (const body of [
      { tagline: "Not mine" },
      { showOnSite: false },
      { founderIds: [w.gus.person.id] },
      { founderIds: [w.fran.person.id, w.gus.person.id] },
      { name: "!!!" },
    ]) {
      const result = await patch(w, w.gus.cookie, w.franLabs, body);
      expect([body, result.status, result.json]).toEqual([body, 403, FOUNDERS_ONLY]);
    }
    expect(await stored(w, w.franLabs)).toEqual(before);
  });

  it("is refused to an account with no profile once the venture has founders", async () => {
    const w = await world();
    const result = await patch(w, w.nell.cookie, w.franLabs, { tagline: "Not mine" });
    expect([result.status, result.json]).toEqual([403, FOUNDERS_ONLY]);
    // A venture nobody founded is open to it, but it can't show one.
    expect((await patch(w, w.nell.cookie, w.orphan, { tagline: "Anyone's" })).status).toBe(200);
    const shown = await patch(w, w.nell.cookie, w.orphan, { showOnSite: true });
    expect([shown.status, shown.json]).toEqual([403, SHOW_FOUNDERS_ONLY]);
    const created = await w.app.call("POST", "ventures", {
      cookie: w.nell.cookie,
      body: { name: "Nell Co", showOnSite: true },
    });
    expect([created.status, created.json]).toEqual([403, SHOW_FOUNDERS_ONLY]);
  });

  it("lets any member claim a venture with no founders, after which it is theirs", async () => {
    const w = await world();
    const claimed = await patch(w, w.gus.cookie, w.orphan, {
      founderIds: [w.gus.person.id],
      showOnSite: true,
    });
    expect(claimed.status).toBe(200);
    expect(claimed.json.item).toMatchObject({
      founderIds: [w.gus.person.id],
      showOnSite: true,
      canEdit: true,
    });
    const late = await patch(w, w.fran.cookie, w.orphan, { founderIds: [w.fran.person.id] });
    expect([late.status, late.json]).toEqual([403, FOUNDERS_ONLY]);
    const read = await w.app.call("GET", `ventures/${w.orphan.id}`, { cookie: w.fran.cookie });
    expect(read.json.item.canEdit).toBe(false);
  });

  it("lets a member claim a venture for someone else, who then owns it", async () => {
    const w = await world();
    const result = await patch(w, w.gus.cookie, w.orphan, { founderIds: [w.fran.person.id] });
    expect(result.status).toBe(200);
    expect(result.json.item.canEdit).toBe(false);
    expect((await patch(w, w.gus.cookie, w.orphan, { tagline: "x" })).status).toBe(403);
    expect((await patch(w, w.fran.cookie, w.orphan, { tagline: "Mine now" })).status).toBe(200);
  });

  it("lets a founder leave, after which they can't change it", async () => {
    const w = await world();
    await patch(w, w.fran.cookie, w.franLabs, { founderIds: [w.fran.person.id, w.gus.person.id] });
    const left = await patch(w, w.fran.cookie, w.franLabs, { founderIds: [w.gus.person.id] });
    expect(left.status).toBe(200);
    expect(left.json.item.canEdit).toBe(false);
    const after = await patch(w, w.fran.cookie, w.franLabs, { tagline: "Still mine?" });
    expect([after.status, after.json]).toEqual([403, FOUNDERS_ONLY]);
    // Removing every founder opens it to all members again.
    expect((await patch(w, w.gus.cookie, w.franLabs, { founderIds: [] })).status).toBe(200);
    expect((await patch(w, w.fran.cookie, w.franLabs, { tagline: "Open" })).status).toBe(200);
  });
});

describe("showing a venture on entcornell.com", () => {
  it("needs the writer among the founders after the write", async () => {
    const w = await world();
    // A member creating a venture shows it only as one of its founders.
    const create = (cookie, body) => w.app.call("POST", "ventures", { cookie, body });
    const mine = await create(w.gus.cookie, {
      name: "Gus Labs",
      founderIds: [w.gus.person.id],
      showOnSite: true,
    });
    expect([mine.status, mine.json.item.canEdit]).toEqual([201, true]);
    for (const founderIds of [[], [w.fran.person.id]]) {
      const theirs = await create(w.gus.cookie, {
        name: "Theirs Co",
        founderIds,
        showOnSite: true,
      });
      expect([founderIds, theirs.status, theirs.json]).toEqual([
        founderIds,
        403,
        SHOW_FOUNDERS_ONLY,
      ]);
    }
    expect((await create(w.gus.cookie, { name: "Theirs Co", founderIds: [] })).status).toBe(201);

    // A venture with no founders: showing it needs claiming it in the same write.
    const unclaimed = await patch(w, w.gus.cookie, w.orphan, { showOnSite: true });
    expect([unclaimed.status, unclaimed.json]).toEqual([403, SHOW_FOUNDERS_ONLY]);
    expect((await stored(w, w.orphan)).showOnSite).toBe(false);
  });

  it("refuses a founder leaving a venture on show, until it is off", async () => {
    const w = await world();
    const both = [w.fran.person.id, w.gus.person.id];
    await patch(w, w.fran.cookie, w.franLabs, { founderIds: both, showOnSite: true });
    const leave = await patch(w, w.fran.cookie, w.franLabs, { founderIds: [w.gus.person.id] });
    expect([leave.status, leave.json]).toEqual([403, SHOW_FOUNDERS_ONLY]);
    const off = await patch(w, w.fran.cookie, w.franLabs, {
      founderIds: [w.gus.person.id],
      showOnSite: false,
    });
    expect(off.status).toBe(200);
    expect(await stored(w, w.franLabs)).toMatchObject({
      founderIds: [w.gus.person.id],
      showOnSite: false,
    });
  });

  it("lets anyone who may change a venture take it off, and only a founder put it on", async () => {
    const w = await world();
    // An admin showed a venture nobody founded.
    await patch(w, w.admin.cookie, w.orphan, { showOnSite: true });
    // A member may take it off, but an edit that leaves it on is refused.
    const edit = await patch(w, w.gus.cookie, w.orphan, { tagline: "Still shown" });
    expect([edit.status, edit.json]).toEqual([403, SHOW_FOUNDERS_ONLY]);
    const off = await patch(w, w.gus.cookie, w.orphan, { showOnSite: false, tagline: "Hidden" });
    expect(off.status).toBe(200);
    const on = await patch(w, w.gus.cookie, w.orphan, { showOnSite: true });
    expect([on.status, on.json]).toEqual([403, SHOW_FOUNDERS_ONLY]);
  });
});

describe("founders a member can't see", () => {
  it("count as absent: the venture reads and changes as one with no founders", async () => {
    const w = await world();
    const before = await w.app.call("GET", `ventures/${w.quiet.id}`, { cookie: w.gus.cookie });
    expect(before.json.item).toMatchObject({ founderIds: [], canEdit: true });
    const quiet = await patch(w, w.gus.cookie, w.quiet, { tagline: "Edited" });
    const orphan = await patch(w, w.gus.cookie, w.orphan, { tagline: "Edited" });
    expect([quiet.status, orphan.status]).toEqual([200, 200]);
    // Claiming it keeps the hidden founder, unseen.
    const claimed = await patch(w, w.gus.cookie, w.quiet, { founderIds: [w.gus.person.id] });
    expect(claimed.json.item.founderIds).toEqual([w.gus.person.id]);
    expect((await stored(w, w.quiet)).founderIds).toEqual([w.gus.person.id, w.hal.person.id]);
    // The show refusal reads the same for both.
    const show = async (venture) =>
      (await patch(w, w.fran.cookie, venture, { showOnSite: true })).json;
    expect(await show(w.orphan)).toEqual(SHOW_FOUNDERS_ONLY);
  });

  it("are never named in a refusal", async () => {
    const w = await world();
    const withHidden = await w.app.addRecord("ventures", {
      name: "Mixed Labs",
      founderIds: [w.hal.person.id, w.fran.person.id],
    });
    const refused = await patch(w, w.gus.cookie, withHidden, { tagline: "x" });
    const plain = await patch(w, w.gus.cookie, w.franLabs, { tagline: "x" });
    expect([refused.status, refused.json]).toEqual([plain.status, plain.json]);
    const text = JSON.stringify(refused.json);
    expect(text).not.toContain(w.hal.person.id);
    expect(text).not.toContain("Hal Hidden");
    const shown = await patch(w, w.gus.cookie, w.quiet, { showOnSite: true });
    expect(JSON.stringify(shown.json)).not.toContain(w.hal.person.id);
    expect(shown.json).toEqual(SHOW_FOUNDERS_ONLY);
  });

  it("include the member's own hidden profile: Hal owns his venture", async () => {
    const w = await world();
    const read = await w.app.call("GET", `ventures/${w.quiet.id}`, { cookie: w.hal.cookie });
    expect(read.json.item).toMatchObject({ founderIds: [w.hal.person.id], canEdit: true });
    const shown = await patch(w, w.hal.cookie, w.quiet, { showOnSite: true, tagline: "Mine" });
    expect(shown.status).toBe(200);
    // Hal isn't a founder of Fran Labs, and his hidden profile doesn't change that.
    const other = await patch(w, w.hal.cookie, w.franLabs, { tagline: "x" });
    expect([other.status, other.json]).toEqual([403, FOUNDERS_ONLY]);
  });

  it("count for a deleted founder too", async () => {
    const w = await world();
    const gone = await w.app.addPerson({ name: "Gil Gone" });
    const venture = await w.app.addRecord("ventures", {
      name: "Gone Labs",
      founderIds: [gone.id],
    });
    await w.app.store.softDelete("people", gone.id);
    const result = await patch(w, w.gus.cookie, venture, { founderIds: [w.gus.person.id] });
    expect(result.status).toBe(200);
    expect((await stored(w, venture)).founderIds).toEqual([w.gus.person.id, gone.id]);
  });
});

describe("admins", () => {
  it("change, claim and show any venture, with an account or the admin password", async () => {
    const w = await world();
    for (const cookie of [w.admin.cookie, w.adminPassword]) {
      for (const [venture, body] of [
        [w.franLabs, { tagline: "Admin edit", showOnSite: true }],
        [w.quiet, { tagline: "Admin edit", showOnSite: true }],
        [w.orphan, { showOnSite: true, founderIds: [w.fran.person.id] }],
        [w.franLabs, { founderIds: [w.gus.person.id], showOnSite: true }],
      ]) {
        const result = await patch(w, cookie, venture, body);
        expect([venture.name, result.status, result.json.item.canEdit]).toEqual([
          venture.name,
          200,
          true,
        ]);
      }
      const created = await w.app.call("POST", "ventures", {
        cookie,
        body: {
          name: `Shown by ${cookie === w.admin.cookie ? "account" : "password"}`,
          showOnSite: true,
        },
      });
      expect(created.status).toBe(201);
    }
  });
});

describe("canEdit", () => {
  it("tells each viewer whether they may change each venture, in every read", async () => {
    const w = await world();
    const expected = (cookie) =>
      ({
        [w.fran.cookie]: { "Fran Labs": true, "Quiet Labs": true, "Orphan Co": true },
        [w.gus.cookie]: { "Fran Labs": false, "Quiet Labs": true, "Orphan Co": true },
        [w.hal.cookie]: { "Fran Labs": false, "Quiet Labs": true, "Orphan Co": true },
        [w.nell.cookie]: { "Fran Labs": false, "Quiet Labs": true, "Orphan Co": true },
        [w.admin.cookie]: { "Fran Labs": true, "Quiet Labs": true, "Orphan Co": true },
        [w.adminPassword]: { "Fran Labs": true, "Quiet Labs": true, "Orphan Co": true },
        [w.brother]: { "Fran Labs": false, "Quiet Labs": false, "Orphan Co": false },
      })[cookie];
    const flags = (items) => Object.fromEntries(items.map((item) => [item.name, item.canEdit]));
    for (const cookie of [
      w.fran.cookie,
      w.gus.cookie,
      w.hal.cookie,
      w.nell.cookie,
      w.admin.cookie,
      w.adminPassword,
      w.brother,
    ]) {
      const boot = await w.app.call("GET", "bootstrap", { cookie });
      expect(flags(boot.json.ventures)).toEqual(expected(cookie));
      const list = await w.app.call("GET", "ventures", { cookie });
      expect(flags(list.json.items)).toEqual(expected(cookie));
      for (const venture of [w.franLabs, w.quiet, w.orphan]) {
        const one = await w.app.call("GET", `ventures/${venture.id}`, { cookie });
        expect(one.json.item.canEdit).toBe(expected(cookie)[venture.name]);
      }
    }
  });

  it("is set by the server, never taken from a write", async () => {
    const w = await world();
    const result = await patch(w, w.fran.cookie, w.franLabs, { canEdit: true, tagline: "x" });
    expect(result.status).toBe(400);
    expect(result.json.error.fields).toEqual({ canEdit: "set by the server" });
  });

  it("stays off the public feed and other collections", async () => {
    const w = await world();
    await patch(w, w.fran.cookie, w.franLabs, { showOnSite: true });
    await patch(w, w.admin.cookie, w.franLabs, { siteApproved: true });
    const feed = await w.app.call("GET", "public/ventures", { headers: { "X-ENT-Portal": null } });
    expect(feed.json.ventures[0].name).toBe("Fran Labs");
    expect(feed.json.ventures[0]).not.toHaveProperty("canEdit");
    const people = await w.app.call("GET", "people", { cookie: w.fran.cookie });
    expect(people.json.items[0]).not.toHaveProperty("canEdit");
  });
});

describe("the order of the answers", () => {
  it("refuses a non-founder before the body and the version are checked", async () => {
    const w = await world();
    const stale = await patch(w, w.gus.cookie, w.franLabs, { tagline: "x" }, { "If-Match": "99" });
    expect([stale.status, stale.json]).toEqual([403, FOUNDERS_ONLY]);
    const bad = await patch(w, w.gus.cookie, w.franLabs, { tagline: 5 });
    expect([bad.status, bad.json]).toEqual([403, FOUNDERS_ONLY]);
    // A founder gets the usual answers.
    const founderStale = await patch(
      w,
      w.fran.cookie,
      w.franLabs,
      { tagline: "x" },
      {
        "If-Match": "99",
      },
    );
    expect([founderStale.status, founderStale.json.error.code]).toEqual([409, "version_conflict"]);
    expect(founderStale.json.error).not.toHaveProperty("fields");
    const founderBad = await patch(w, w.fran.cookie, w.franLabs, { tagline: 5, showOnSite: true });
    expect(founderBad.status).toBe(400);
  });

  it("checks showing after the body and before the version", async () => {
    const w = await world();
    const bad = await patch(w, w.gus.cookie, w.orphan, { showOnSite: true, tagline: 5 });
    expect(bad.status).toBe(400);
    const stale = await patch(
      w,
      w.gus.cookie,
      w.orphan,
      { showOnSite: true },
      { "If-Match": "99" },
    );
    expect([stale.status, stale.json]).toEqual([403, SHOW_FOUNDERS_ONLY]);
  });

  it("answers version_conflict when the venture changed after the founders were checked", async () => {
    // A store that lets Fran claim the venture between Gus's read and his write.
    const inner = createMemoryStore();
    let meanwhile = null;
    const store = {
      ...inner,
      async update(...args) {
        const work = meanwhile;
        meanwhile = null;
        if (work) await work();
        return inner.update(...args);
      },
    };
    const w = await world({ store });
    meanwhile = () => inner.update("ventures", w.orphan.id, { founderIds: [w.fran.person.id] });
    const late = await patch(w, w.gus.cookie, w.orphan, { founderIds: [w.gus.person.id] });
    expect([late.status, late.json.error.code]).toEqual([409, "version_conflict"]);
    expect((await stored(w, w.orphan)).founderIds).toEqual([w.fran.person.id]);
  });

  it("answers version_conflict to an If-Match newer than the version the founders were checked on", async () => {
    // Fran claims the venture right after Gus's read, and Gus sends the version her claim brings
    // it to, guessed.
    const inner = createMemoryStore();
    let meanwhile = null;
    const store = {
      ...inner,
      async get(collection, id) {
        const record = await inner.get(collection, id);
        const work = collection === "ventures" ? meanwhile : null;
        if (work) meanwhile = null;
        if (work) await work();
        return record;
      },
    };
    const w = await world({ store });
    const next = String(w.orphan.version + 1);
    meanwhile = () => inner.update("ventures", w.orphan.id, { founderIds: [w.fran.person.id] });
    const late = await patch(
      w,
      w.gus.cookie,
      w.orphan,
      { founderIds: [w.gus.person.id], showOnSite: true },
      { "If-Match": next },
    );
    expect([late.status, late.json.error.code]).toEqual([409, "version_conflict"]);
    expect(await stored(w, w.orphan)).toMatchObject({
      founderIds: [w.fran.person.id],
      showOnSite: false,
    });
    // Without a write in between, the same If-Match is simply out of date.
    const stale = await patch(w, w.gus.cookie, w.franLabs, { tagline: "x" }, { "If-Match": "1" });
    expect(stale.status).toBe(403);
    const ahead = await patch(w, w.fran.cookie, w.franLabs, { tagline: "x" }, { "If-Match": "9" });
    expect([ahead.status, ahead.json.error.code]).toEqual([409, "version_conflict"]);
    // An admin's If-Match is checked by the store, as for every other record.
    const current = (await stored(w, w.orphan)).version;
    const adminWrite = await patch(
      w,
      w.admin.cookie,
      w.orphan,
      { tagline: "Checked" },
      { "If-Match": String(current) },
    );
    expect(adminWrite.status).toBe(200);
  });
});

describe("venture names", () => {
  it("use the key the site imports from schema.js", () => {
    expect(ventureNameKey("Café Labs")).toBe("cafelabs");
    expect(ventureNameKey("  CAFE-labs!! ")).toBe("cafelabs");
    expect(ventureNameKey("Ünïcode & Co. 2")).toBe("unicodeco2");
    expect(ventureNameKey("!!!")).toBe("");
    expect(ventureNameKey(null)).toBe("");
    // Compatibility forms fold to the letters they stand for (NFKD).
    expect(ventureNameKey("\uFF26\uFF52\uFF41\uFF4E Labs")).toBe("franlabs");
    expect(ventureNameKey("\u{1D405}\u{1D42B}\u{1D41A}\u{1D427} Labs")).toBe("franlabs");
    expect(ventureNameKey("Pro\uFB01t Co")).toBe("profitco");
    expect(ventureNameKey("\u2168 Co")).toBe("ixco");
    expect(ventureNameKey("\u24BB\u24C7\u24B6\u24C3 Labs")).toBe("franlabs");
  });

  it("keep an approval only through a change of case or spacing (approvalNameKey)", () => {
    expect(approvalNameKey("  FRAN   labs ")).toBe(approvalNameKey("Fran Labs"));
    for (const name of ["Fran·Labs", "Fran Labs \u{1F680}", "Frán Labs", "\uFF26ran Labs"]) {
      expect([name, approvalNameKey(name) === approvalNameKey("Fran Labs")]).toEqual([name, false]);
    }
    // The same text composed or decomposed is one name.
    expect(approvalNameKey("Fra\u0301n")).toBe(approvalNameKey("Fr\u00E1n"));
    // Only ASCII spaces and tabs count as spacing: any other space or invisible character, in
    // the middle or at either end, is a change.
    expect(approvalNameKey("\tFran \t Labs\t")).toBe(approvalNameKey("Fran Labs"));
    for (const char of ["\u00A0", "\u3000", "\u2028", "\u2029", "\uFEFF"]) {
      for (const name of [`Fran${char}Labs`, `Fran Labs${char}`, `${char}Fran Labs`]) {
        const key = JSON.stringify(name);
        expect([key, approvalNameKey(name) === approvalNameKey("Fran Labs")]).toEqual([key, false]);
      }
    }
  });

  it("fold full-width, mathematical, ligature, Roman numeral and circled forms", async () => {
    const w = await world();
    const create = (name) =>
      w.app.call("POST", "ventures", { cookie: w.gus.cookie, body: { name } });
    expect((await create("Profit Co")).status).toBe(201);
    expect((await create("IX Co")).status).toBe(201);
    for (const name of [
      "\uFF26\uFF52\uFF41\uFF4E Labs",
      "Fran La\uFF42s",
      "\u{1D405}\u{1D42B}\u{1D41A}\u{1D427} Labs",
      "\u24BB\u24C7\u24B6\u24C3 Labs",
      "Pro\uFB01t Co",
      "\u2168 Co",
    ]) {
      const result = await create(name);
      expect([name, result.status, result.json]).toEqual([name, 409, NAME_TAKEN]);
    }
    // A lookalike letter of another script is a different letter, dropped from the key, so
    // "Fr\u0430n Labs" (Cyrillic a) keys as "frnlabs". A known gap, written up in the README.
    expect((await create("Fr\u0430n Labs")).status).toBe(201);
    // A folded name no longer takes a shorter name's key: "Labs" stays free.
    expect((await create("Labs")).status).toBe(201);
  });

  it("refuse a second live venture by case, accents, punctuation or spacing", async () => {
    const w = await world();
    const create = (name) =>
      w.app.call("POST", "ventures", { cookie: w.gus.cookie, body: { name } });
    expect((await create("Café Labs")).status).toBe(201);
    for (const name of ["café labs", "Cafe Labs", "CAFÉ-LABS!", "Ca fé  Labs", "cafe.labs"]) {
      const result = await create(name);
      expect([name, result.status, result.json]).toEqual([name, 409, NAME_TAKEN]);
    }
    expect((await create("Café Labs 2")).status).toBe(201);
  });

  it("refuse hidden characters: zero-width ones and line or paragraph separators", async () => {
    const w = await world();
    for (const name of ["Fran\uFEFFLabs", "Fran\u2028Labs", "Fran\u2029Labs", "Fran\u200BLabs"]) {
      const result = await patch(w, w.fran.cookie, w.franLabs, { name });
      expect([JSON.stringify(name), result.status, result.json.error.fields]).toEqual([
        JSON.stringify(name),
        400,
        { name: "has a hidden character" },
      ]);
    }
    const spaced = await patch(w, w.fran.cookie, w.franLabs, { name: "Fran\u00A0Labs" });
    expect(spaced.status).toBe(200);
    // The other founders' names, which the public page shows too, follow the same rule.
    for (const otherFounders of ["Ann\uFEFFRoe", "Ann\u2028Roe", "Ann\u2029Roe", "Ann\u200BRoe"]) {
      const result = await patch(w, w.fran.cookie, w.franLabs, { otherFounders });
      expect([JSON.stringify(otherFounders), result.status, result.json.error.fields]).toEqual([
        JSON.stringify(otherFounders),
        400,
        { otherFounders: "has a hidden character" },
      ]);
    }
    const created = await w.app.call("POST", "ventures", {
      cookie: w.gus.cookie,
      body: { name: "Gus Co", otherFounders: "Ann\u200DRoe" },
    });
    expect(created.json.error.fields).toEqual({ otherFounders: "has a hidden character" });
    const friend = await patch(w, w.fran.cookie, w.franLabs, { otherFounders: "Ann\u00A0Roe" });
    expect(friend.status).toBe(200);
  });

  it("need a letter or a digit", async () => {
    const w = await world();
    for (const name of ["!!!", "\u2014", "\u65e5\u672c"]) {
      const result = await w.app.call("POST", "ventures", { cookie: w.gus.cookie, body: { name } });
      expect([name, result.status, result.json.error.fields]).toEqual([
        name,
        400,
        { name: "needs a letter or a digit" },
      ]);
    }
    const renamed = await patch(w, w.fran.cookie, w.franLabs, { name: "..." });
    expect(renamed.json.error.fields).toEqual({ name: "needs a letter or a digit" });
  });

  it("refuse a rename onto another venture's name, but not onto its own", async () => {
    const w = await world();
    const taken = await patch(w, w.fran.cookie, w.franLabs, { name: "orphan co." });
    expect([taken.status, taken.json]).toEqual([409, NAME_TAKEN]);
    const own = await patch(w, w.fran.cookie, w.franLabs, { name: "FRAN-LABS" });
    expect([own.status, own.json.item.name]).toEqual([200, "FRAN-LABS"]);
  });

  it("are freed by a delete, and refuse a restore that would clash", async () => {
    const w = await world();
    const admin = w.admin.cookie;
    await w.app.call("DELETE", `ventures/${w.orphan.id}`, { cookie: admin });
    const reuse = await w.app.call("POST", "ventures", {
      cookie: w.gus.cookie,
      body: { name: "Orphan-Co" },
    });
    expect(reuse.status).toBe(201);
    const restore = await w.app.call("POST", `ventures/${w.orphan.id}/restore`, { cookie: admin });
    expect([restore.status, restore.json]).toEqual([409, NAME_TAKEN]);
    expect(await w.app.store.get("ventures", w.orphan.id)).toBeNull();
    await patch(w, w.gus.cookie, reuse.json.item.id, { name: "Another Co" });
    const again = await w.app.call("POST", `ventures/${w.orphan.id}/restore`, { cookie: admin });
    expect(again.status).toBe(200);
  });

  it("refuse an import that would list a name twice, and accept one onto its own id", async () => {
    const w = await world();
    const admin = w.admin.cookie;
    const importing = (ventures) =>
      w.app.call("POST", "admin/import", { cookie: admin, body: { collections: { ventures } } });
    const twice = await importing([
      { id: "v_newone0001", name: "Twin Labs" },
      { id: "v_newone0002", name: "twin-labs" },
    ]);
    expect([twice.status, twice.json.error.code]).toEqual([400, "invalid"]);
    expect(twice.json.error.fields).toEqual({ "ventures.v_newone0002.name": "already listed" });
    const clash = await importing([{ id: "v_newone0003", name: "FRAN LABS" }]);
    expect(clash.json.error.fields).toEqual({ "ventures.v_newone0003.name": "already listed" });
    expect(await w.app.store.get("ventures", "v_newone0001")).toBeNull();
    const own = await importing([{ id: w.franLabs.id, name: "Fran-Labs" }]);
    expect(own.status).toBe(200);
    // A venture deleted in the file is skipped, so it clashes with nothing.
    const deleted = await importing([
      { id: "v_newone0004", name: "Orphan Co", deletedAt: "2026-12-01T00:00:00.000Z" },
    ]);
    expect(deleted.status).toBe(200);
  });

  it("tell a name clash from a version conflict by code and fields", async () => {
    const w = await world();
    const clash = await patch(w, w.fran.cookie, w.franLabs, { name: "Orphan Co" });
    const stale = await patch(w, w.fran.cookie, w.franLabs, { name: "New" }, { "If-Match": "99" });
    expect(clash.json.error).toMatchObject({
      code: "conflict",
      fields: { name: "already listed" },
    });
    expect(stale.json.error).toEqual({
      code: "version_conflict",
      message: "Someone changed this since you opened it. Reload and try again.",
    });
  });
});

// An admin approves a venture before it shows on entcornell.com (siteApproved). A member's
// change to its founders or to its name's key sends it back to an admin; nothing else does.
describe("approval for entcornell.com", () => {
  const approve = async (w, venture, cookie = w.admin.cookie) => {
    const result = await patch(w, cookie, venture, { siteApproved: true });
    expect(result.status).toBe(200);
    return result.json.item;
  };
  const approvalOf = async (w, venture) => {
    const { siteApprovedAt, siteApprovedBy } = await stored(w, venture);
    return { siteApprovedAt, siteApprovedBy };
  };
  const lastChanged = async (w) => (await w.app.store.audit.list({ limit: 1 }))[0].details.changed;

  it("is set by admins alone; nobody sends its time or who approved", async () => {
    const w = await world();
    const member = await patch(w, w.fran.cookie, w.franLabs, { siteApproved: true });
    expect([member.status, member.json.error.fields]).toEqual([
      400,
      { siteApproved: "admin only" },
    ]);
    const created = await w.app.call("POST", "ventures", {
      cookie: w.fran.cookie,
      body: { name: "Fran Two", founderIds: [w.fran.person.id], siteApproved: true },
    });
    expect([created.status, created.json.error.fields]).toEqual([
      400,
      { siteApproved: "admin only" },
    ]);
    for (const body of [{ siteApprovedAt: "2026-12-01T00:00:00Z" }, { siteApprovedBy: "Me" }]) {
      const result = await patch(w, w.admin.cookie, w.franLabs, body);
      expect([result.status, result.json.error.fields]).toEqual([
        400,
        { [Object.keys(body)[0]]: "set by the server" },
      ]);
    }
    expect(await approvalOf(w, w.franLabs)).toEqual({ siteApprovedAt: null, siteApprovedBy: null });

    const item = await approve(w, w.franLabs);
    const now = w.app.now().toISOString();
    expect(item).toMatchObject({
      siteApproved: true,
      siteApprovedAt: now,
      siteApprovedBy: "Ada Admin",
    });
    expect(await lastChanged(w)).toEqual(["siteApproved"]);
    // Everyone sees whether and when; only admins see who.
    for (const cookie of [w.fran.cookie, w.gus.cookie, w.brother]) {
      const read = await w.app.call("GET", `ventures/${w.franLabs.id}`, { cookie });
      expect(read.json.item).toMatchObject({ siteApproved: true, siteApprovedAt: now });
      expect(read.json.item).not.toHaveProperty("siteApprovedBy");
    }
    const unapproved = await w.app.call("GET", `ventures/${w.orphan.id}`, { cookie: w.brother });
    expect(unapproved.json.item).toMatchObject({ siteApproved: false, siteApprovedAt: null });

    const withdrawn = await patch(w, w.admin.cookie, w.franLabs, { siteApproved: false });
    expect(withdrawn.json.item).toMatchObject({ siteApproved: false, siteApprovedAt: null });
    expect(await lastChanged(w)).toEqual(["siteApproved"]);
  });

  it("goes away when a member changes the founders, claims the venture or renames it beyond case and spacing", async () => {
    const w = await world();
    const cases = [
      [w.fran, w.franLabs, { founderIds: [w.fran.person.id, w.gus.person.id] }],
      [w.fran, w.franLabs, { founderIds: [w.fran.person.id] }],
      [w.fran, w.franLabs, { name: "Fran Labs Two", tagline: "Renamed" }],
      // Renames that keep ventureNameKey but change what the public page shows.
      [w.fran, w.franLabs, { name: "Fran·Labs" }],
      [w.fran, w.franLabs, { name: "Fran Labs \u{1F680}" }],
      [w.fran, w.franLabs, { name: "Frán Labs" }],
      [w.fran, w.franLabs, { name: "\uFF26\uFF52\uFF41\uFF4E Labs" }],
      // A space that isn't an ASCII space or tab is a change, not spacing.
      [w.fran, w.franLabs, { name: "Fran\u00A0Labs" }],
      [w.fran, w.franLabs, { name: "Fran\u3000Labs" }],
      // The founders the public page names that aren't in the portal.
      [w.fran, w.franLabs, { otherFounders: "Gus Member" }],
      [w.fran, w.franLabs, { otherFounders: "Ann\u00A0Roe" }],
      [w.fran, w.franLabs, { otherFounders: "Ann\u3000Roe" }],
      // Claims: a venture with no founders, and one whose only founder Gus can't see.
      [w.gus, w.orphan, { founderIds: [w.gus.person.id] }],
      [w.fran, w.quiet, { founderIds: [w.fran.person.id] }],
    ];
    for (const [member, venture, body] of cases) {
      // Each rename starts from "Fran Labs" and "Ann Roe" (an admin's write keeps the approval).
      if (body.name) await patch(w, w.admin.cookie, venture, { name: "Fran Labs" });
      if (body.otherFounders) await patch(w, w.admin.cookie, venture, { otherFounders: "Ann Roe" });
      await approve(w, venture);
      const result = await patch(w, member.cookie, venture, body);
      expect([body, result.status, result.json.item.siteApproved]).toEqual([body, 200, false]);
      expect(result.json.item.siteApprovedAt).toBeNull();
      expect(await approvalOf(w, venture)).toEqual({ siteApprovedAt: null, siteApprovedBy: null });
      expect(await lastChanged(w)).toEqual([...Object.keys(body), "siteApproved"]);
    }
    // Hal stays among Quiet Labs' founders, unseen by Fran.
    expect((await stored(w, w.quiet)).founderIds).toEqual([w.fran.person.id, w.hal.person.id]);
  });

  it("stays through a member's other changes, a rename of case or spacing and founders sent back", async () => {
    const w = await world();
    const both = [w.fran.person.id, w.gus.person.id];
    await patch(w, w.admin.cookie, w.franLabs, { founderIds: both, otherFounders: "A Friend" });
    await patch(w, w.admin.cookie, w.quiet, { founderIds: [w.hal.person.id, w.fran.person.id] });
    for (const venture of [w.franLabs, w.quiet]) await approve(w, venture);
    const before = await approvalOf(w, w.franLabs);
    w.app.advance(60);
    for (const body of [
      { tagline: "Still approved", website: "https://example.com" },
      { showOnSite: true },
      { showOnSite: false },
      { founderIds: [...both].reverse() },
      { name: "FRAN labs" },
      { name: "  Fran   LABS " },
      { otherFounders: "a   FRIEND" },
      { otherFounders: "A\tfriend" },
      { name: "Fran\t Labs" },
    ]) {
      const result = await patch(w, w.fran.cookie, w.franLabs, body);
      expect([body, result.status, result.json.item.siteApproved]).toEqual([body, 200, true]);
      expect(await lastChanged(w)).toEqual(Object.keys(body));
    }
    expect(await approvalOf(w, w.franLabs)).toEqual(before);
    // Fran sends Quiet Labs' founders as Fran sees them: Hal, hidden, is kept, so nobody left.
    const quiet = await patch(w, w.fran.cookie, w.quiet, { founderIds: [w.fran.person.id] });
    expect(quiet.json.item.siteApproved).toBe(true);
  });

  it("goes away when a member changes the logo, which must be one they uploaded", async () => {
    const w = await world();
    const upload = async (member) => {
      const result = await w.app.call("POST", "photos", { cookie: member.cookie, raw: PNG });
      expect(result.status).toBe(201);
      return result.json.photo;
    };
    // Gus's profile photo, which Fran can load in the portal but must not put on the public site.
    const headshot = await upload(w.gus);
    const profile = await w.app.call("PATCH", `people/${w.gus.person.id}`, {
      cookie: w.gus.cookie,
      body: { photo: headshot },
    });
    expect(profile.status).toBe(200);
    await patch(w, w.fran.cookie, w.franLabs, { showOnSite: true });
    await approve(w, w.franLabs);
    const borrowed = await patch(w, w.fran.cookie, w.franLabs, { logo: headshot });
    expect([borrowed.status, borrowed.json.error.fields]).toEqual([400, { logo: "unknown photo" }]);
    expect((await stored(w, w.franLabs)).siteApprovedAt).not.toBeNull();

    const own = await upload(w.fran);
    const changed = await patch(w, w.fran.cookie, w.franLabs, { logo: own });
    expect([changed.status, changed.json.item.siteApproved]).toEqual([200, false]);
    expect(await lastChanged(w)).toEqual(["logo", "siteApproved"]);
    // Sent back unchanged, it stays; an admin may link any photo and keeps the approval.
    await approve(w, w.franLabs);
    const same = await patch(w, w.fran.cookie, w.franLabs, { logo: own, tagline: "Same logo" });
    expect(same.json.item.siteApproved).toBe(true);
    const byAdmin = await patch(w, w.admin.cookie, w.franLabs, { logo: headshot });
    expect([byAdmin.status, byAdmin.json.item.siteApproved]).toEqual([200, true]);
    // Even then, a person's photo is never served as a public logo.
    const logo = await w.app.call("GET", `public/ventures/${w.franLabs.id}/logo`, {
      headers: { "X-ENT-Portal": null },
    });
    expect(logo.status).toBe(404);
  });

  it("never goes away on an admin's change, and an admin's siteApproved true approves anew", async () => {
    const w = await world();
    for (const cookie of [w.admin.cookie, w.adminPassword]) {
      const first = await approve(w, w.franLabs, cookie);
      w.app.advance(60);
      const edited = await patch(w, cookie, w.franLabs, {
        founderIds: [w.gus.person.id],
        name: `Renamed ${first.version}`,
      });
      expect(edited.json.item).toMatchObject({
        siteApproved: true,
        siteApprovedAt: first.siteApprovedAt,
      });
      w.app.advance(60);
      // "Looks fine": approving again, here with a founders change too, stamps a new time.
      const again = await patch(w, cookie, w.franLabs, {
        founderIds: [w.fran.person.id],
        siteApproved: true,
      });
      expect(again.json.item).toMatchObject({
        siteApproved: true,
        siteApprovedAt: w.app.now().toISOString(),
        updatedAt: w.app.now().toISOString(),
      });
    }
  });

  it("comes back with an export imported into an empty portal", async () => {
    const w = await world();
    await patch(w, w.fran.cookie, w.franLabs, { showOnSite: true });
    const approved = await approve(w, w.franLabs);
    await patch(w, w.fran.cookie, w.orphan, { showOnSite: false });
    const exported = await w.app.call("GET", "admin/export", { cookie: w.admin.cookie });

    const fresh = await createTestApp();
    const admin = await fresh.adminAccount({ person: { name: "Ida Importer" } });
    const imported = await fresh.call("POST", "admin/import", {
      cookie: admin.cookie,
      body: { collections: exported.json.collections },
    });
    expect(imported.status).toBe(200);
    // Still approved by Ada, and not changed since: the import's own write moves the approval
    // time up to it, so the Admin page doesn't list the venture as changed since approval.
    const restored = await fresh.store.get("ventures", w.franLabs.id);
    expect(restored).toMatchObject({ siteApprovedBy: "Ada Admin" });
    expect(restored.siteApprovedAt >= approved.siteApprovedAt).toBe(true);
    expect(restored.siteApprovedAt >= restored.updatedAt).toBe(true);
    expect(await fresh.store.get("ventures", w.orphan.id)).toMatchObject({ siteApprovedAt: null });
    const feed = await fresh.call("GET", "public/ventures", { headers: { "X-ENT-Portal": null } });
    expect(feed.json.ventures.map((venture) => venture.name)).toEqual(["Fran Labs"]);
  });

  it("keeps the time of an approval the file shows changed since", async () => {
    const app = await createTestApp();
    app.advance(3600);
    const admin = await app.adminAccount({ person: { name: "Ida Importer" } });
    const venture = (id, name, updatedAt) => ({
      id,
      name,
      showOnSite: true,
      siteApprovedAt: "2026-12-01T00:00:00.000Z",
      siteApprovedBy: "db:seed",
      ...(updatedAt ? { updatedAt } : {}),
    });
    const imported = await app.call("POST", "admin/import", {
      cookie: admin.cookie,
      body: {
        collections: {
          ventures: [
            venture("v_seedfile01", "Seed One"),
            venture("v_seedfile02", "Seed Two", "2026-11-30T00:00:00.000Z"),
            venture("v_seedfile03", "Seed Three", "2026-12-02T00:00:00.000Z"),
          ],
        },
      },
    });
    expect(imported.status).toBe(200);
    const after = await Promise.all(
      ["v_seedfile01", "v_seedfile02", "v_seedfile03"].map((id) => app.store.get("ventures", id)),
    );
    expect(after.map((v) => v.siteApprovedAt >= v.updatedAt)).toEqual([true, true, false]);
    expect(after[2].siteApprovedAt).toBe("2026-12-01T00:00:00.000Z");
  });
});
