// For everyone but admins (members, pending accounts, the brother password) the API answers as
// if the people they can't see did not exist: hidden people, except a member's own profile,
// and deleted people. No response links to them, names them as a record's author or passes a
// family name down through them, and nobody can link to them, nor unlink them by editing a
// list. Admins see and write the data as it is. All names here are made up.
import { describe, expect, it } from "vitest";
import { ADMIN_PASSWORD, BROTHER_PASSWORD, createTestApp } from "../helpers/app.js";

const UNKNOWN = "p_zzzzzzzzzz";

// Sam writes a venture and is linked from everything, then an admin hides Sam; Gil is linked
// too, then deleted. Vera (Sam's little) and Pia (Sam's little, Lu's big) stay listed.
async function world() {
  const app = await createTestApp();
  const viewer = await app.member({ person: { name: "Vera Viewer", industries: ["AI"] } });
  const secret = await app.member({
    person: { name: "Sam Secret", family: "Phoenix", industries: ["AI"] },
  });
  const sam = secret.person.id;
  const gone = await app.addPerson({ name: "Gil Gone" });
  const peer = await app.addPerson({
    name: "Pia Peer",
    bigId: sam,
    industries: ["AI"],
    openTo: ["cofounder"],
  });
  const little = await app.addPerson({ name: "Lu Little", bigId: peer.id });
  const written = await app.call("POST", "ventures", {
    cookie: secret.cookie,
    body: { name: "Example Labs", founderIds: [peer.id, sam, gone.id] },
  });
  const admin = await app.adminAccount({ person: { name: "Ada Admin" } });
  const add = async (collection, body) =>
    (await app.call("POST", collection, { cookie: admin.cookie, body })).json.item;
  const contact = await add("contacts", { name: "Casey Sample", ownerIds: [sam, peer.id] });
  const interaction = await add("interactions", {
    date: "2026-11-02",
    type: "speaker",
    title: "Founder talk",
    personIds: [gone.id, sam, peer.id],
  });
  const competition = await add("competitions", {
    name: "Fall Pitch Night",
    placements: [
      { place: "1st", personIds: [sam, peer.id] },
      { place: "2nd", personIds: [sam] },
      { place: "1st", prize: "Tie", personIds: [gone.id] },
    ],
  });
  await app.store.update("people", viewer.person.id, { bigId: sam });
  await app.store.update("people", sam, { hidden: true });
  await app.store.softDelete("people", gone.id);
  return {
    app,
    admin,
    viewer,
    secret,
    sam,
    gone: gone.id,
    peer: peer.id,
    little: little.id,
    venture: written.json.item.id,
    contact: contact.id,
    interaction: interaction.id,
    competition: competition.id,
  };
}

// Every read a non-admin can make that could carry a link to a person.
function readRoutes(w) {
  return [
    "bootstrap",
    "lineage",
    "people",
    `people/${w.peer}`,
    "ventures",
    `ventures/${w.venture}`,
    "contacts",
    `contacts/${w.contact}`,
    "interactions",
    `interactions/${w.interaction}`,
    "competitions",
    `competitions/${w.competition}`,
    `match?personId=${w.peer}`,
    "auth/session",
    "me",
  ];
}

describe("links to people a viewer can't see", () => {
  it("are left out of every response but an admin's", async () => {
    const w = await world();
    const { app } = w;
    const brother = await app.login(BROTHER_PASSWORD);
    for (const cookie of [w.viewer.cookie, brother]) {
      for (const route of readRoutes(w)) {
        const { status, json } = await app.call("GET", route, { cookie });
        expect([route, status]).toEqual([route, 200]);
        const text = JSON.stringify(json);
        expect([route, text.includes(w.sam), text.includes(w.gone)]).toEqual([route, false, false]);
      }
    }

    const read = async (route) => (await app.call("GET", route, { cookie: w.viewer.cookie })).json;
    expect((await read(`people/${w.peer}`)).item.bigId).toBeNull();
    expect((await read("me")).person.bigId).toBeNull();
    expect((await read("auth/session")).person.bigId).toBeNull();
    expect((await read("match")).person.bigId).toBeNull();
    expect((await read(`ventures/${w.venture}`)).item.founderIds).toEqual([w.peer]);
    expect((await read(`contacts/${w.contact}`)).item.ownerIds).toEqual([w.peer]);
    expect((await read(`interactions/${w.interaction}`)).item.personIds).toEqual([w.peer]);
    const { placements } = (await read(`competitions/${w.competition}`)).item;
    expect(placements.map((row) => row.personIds)).toEqual([[w.peer], [], []]);

    // Admins see every link as stored.
    const admin = async (route) => (await app.call("GET", route, { cookie: w.admin.cookie })).json;
    expect((await admin(`people/${w.peer}`)).item.bigId).toBe(w.sam);
    expect((await admin(`ventures/${w.venture}`)).item.founderIds).toEqual([w.peer, w.sam, w.gone]);
    const stored = (await admin(`competitions/${w.competition}`)).item.placements;
    expect(stored.map((row) => row.personIds)).toEqual([[w.sam, w.peer], [w.sam], [w.gone]]);
  });

  it("are left out of what a member's own writes send back", async () => {
    const w = await world();
    const { app } = w;
    const cookie = w.viewer.cookie;
    const edit = await app.call("PATCH", `ventures/${w.venture}`, {
      cookie,
      body: { tagline: "Tools for founders" },
    });
    expect(edit.json.item.founderIds).toEqual([w.peer]);
    for (const [method, route, body] of [
      ["PATCH", "me/profile", { headline: "Builds things" }],
      ["PATCH", `people/${w.viewer.person.id}`, { hometown: "Ithaca, NY" }],
      ["POST", "me/review", undefined],
    ]) {
      const result = await app.call(method, route, { cookie, body });
      const person = result.json.person ?? result.json.item;
      expect([route, result.status, person.bigId]).toEqual([route, 200, null]);
    }
    const placements = await app.call("PATCH", `competitions/${w.competition}`, {
      cookie,
      body: { notes: "Ran long." },
    });
    expect(placements.json.item.placements.map((row) => row.personIds)).toEqual([[w.peer], [], []]);
  });

  it("are left out for a pending account too", async () => {
    const w = await world();
    const pending = await w.app.member({
      person: { name: "Pat Pending", bigId: w.sam },
      account: { status: "pending" },
    });
    for (const route of ["me", "auth/session"]) {
      const { status, json } = await w.app.call("GET", route, { cookie: pending.cookie });
      expect([route, status, json.person.bigId]).toEqual([route, 200, null]);
      expect(JSON.stringify(json)).not.toContain(w.sam);
    }
  });

  it("include a hidden member's own profile, for that member", async () => {
    const w = await world();
    const { app } = w;
    const own = await app.call("GET", `ventures/${w.venture}`, { cookie: w.secret.cookie });
    expect(own.json.item.founderIds).toEqual([w.peer, w.sam]);
    const peer = await app.call("GET", `people/${w.peer}`, { cookie: w.secret.cookie });
    expect(peer.json.item.bigId).toBe(w.sam);
    const linked = await app.call("PATCH", `contacts/${w.contact}`, {
      cookie: w.secret.cookie,
      body: { ownerIds: [w.sam] },
    });
    expect(linked.status).toBe(200);
    expect((await app.store.get("contacts", w.contact)).ownerIds).toEqual([w.sam]);
  });
});

describe("authors a viewer can't see", () => {
  it("show as A member, whenever they wrote, and by name again once shown", async () => {
    const w = await world();
    const { app } = w;
    const brother = await app.login(BROTHER_PASSWORD);
    const read = async (cookie) =>
      (await app.call("GET", `ventures/${w.venture}`, { cookie })).json.item;

    // Sam wrote the venture while listed, and is hidden now.
    for (const cookie of [w.viewer.cookie, brother]) {
      const item = await read(cookie);
      expect(item).toMatchObject({ createdBy: "A member", updatedBy: "A member" });
      expect(item).not.toHaveProperty("createdByPersonId");
      expect(item).not.toHaveProperty("updatedByPersonId");
      for (const route of readRoutes(w)) {
        const { json } = await app.call("GET", route, { cookie });
        expect([route, JSON.stringify(json).includes("Sam Secret")]).toEqual([route, false]);
      }
    }

    // Sam edits while hidden: Sam and admins read the name, everyone else "A member".
    const edit = await app.call("PATCH", `ventures/${w.venture}`, {
      cookie: w.secret.cookie,
      body: { tagline: "Quiet edits" },
    });
    expect(edit.json.item).toMatchObject({ createdBy: "Sam Secret", updatedBy: "Sam Secret" });
    expect(await read(w.viewer.cookie)).toMatchObject({
      tagline: "Quiet edits",
      createdBy: "A member",
      updatedBy: "A member",
    });
    expect(await read(w.admin.cookie)).toMatchObject({
      createdBy: "Sam Secret",
      createdByPersonId: w.sam,
      updatedBy: "Sam Secret",
      updatedByPersonId: w.sam,
    });

    // Shown again, Sam's name comes back on everything Sam wrote, hidden or not.
    await app.store.update("people", w.sam, { hidden: false });
    expect(await read(w.viewer.cookie)).toMatchObject({
      createdBy: "Sam Secret",
      updatedBy: "Sam Secret",
    });

    // A deleted author can't be seen either.
    await app.store.softDelete("people", w.sam);
    expect(await read(brother)).toMatchObject({ createdBy: "A member", updatedBy: "A member" });
  });

  it("leave the names of authors the viewer sees, and of the admin password, as they are", async () => {
    const w = await world();
    const { app } = w;
    const admin = await app.login(ADMIN_PASSWORD);
    const edit = await app.call("PATCH", `contacts/${w.contact}`, {
      cookie: admin,
      body: { title: "Partner" },
    });
    expect(edit.json.item).toMatchObject({ updatedBy: "Admin", updatedByPersonId: null });
    const seen = await app.call("GET", `contacts/${w.contact}`, { cookie: w.viewer.cookie });
    expect(seen.json.item).toMatchObject({ createdBy: "Ada Admin", updatedBy: "Admin" });
  });
});

describe("family names", () => {
  it("pass down only through people the viewer can see, on the map and in matches alike", async () => {
    const w = await world();
    const { app } = w;
    const brother = await app.login(BROTHER_PASSWORD);
    for (const cookie of [w.viewer.cookie, brother]) {
      for (const route of ["lineage", "bootstrap"]) {
        const { json } = await app.call("GET", route, { cookie });
        const lineage = route === "lineage" ? json : json.lineage;
        const families = Object.fromEntries(lineage.nodes.map((node) => [node.id, node.family]));
        expect(families).toMatchObject({ [w.viewer.person.id]: null, [w.peer]: null });
        expect(families[w.little]).toBeNull();
        expect(lineage.families).toEqual([]);
      }
    }
    const matches = await app.call("GET", "match", { cookie: w.viewer.cookie });
    const reasons = matches.json.people.flatMap((entry) => entry.reasons);
    expect(reasons).not.toContain("Both in the Phoenix family");

    // An admin's map passes Sam's family name down the whole line.
    const all = await app.call("GET", "lineage", { cookie: w.admin.cookie });
    const named = all.json.nodes.filter((node) => node.family === "Phoenix").map((node) => node.id);
    expect(named.sort()).toEqual([w.sam, w.viewer.person.id, w.peer, w.little].sort());
  });
});

describe("writing links", () => {
  // Each write that can link to a person, as a member, with `id` linked.
  function writes(w, id) {
    return [
      ["POST", "ventures", { name: "New Labs", founderIds: [w.peer, id] }],
      ["PATCH", `ventures/${w.venture}`, { founderIds: [id] }],
      ["PATCH", `contacts/${w.contact}`, { ownerIds: [w.peer, id] }],
      [
        "POST",
        "interactions",
        { date: "2026-12-01", type: "coffee_chat", title: "Coffee", personIds: [id] },
      ],
      [
        "PATCH",
        `competitions/${w.competition}`,
        { placements: [{ place: "1st", personIds: [id] }] },
      ],
      ["PATCH", "me/profile", { bigId: id }],
      ["PATCH", `people/${w.viewer.person.id}`, { bigId: id }],
    ];
  }

  it("refuses a hidden or deleted person exactly as an unknown id", async () => {
    const w = await world();
    const { app } = w;
    const cookie = w.viewer.cookie;
    for (const unseen of [w.sam, w.gone]) {
      const asUnknown = writes(w, UNKNOWN);
      const asUnseen = writes(w, unseen);
      for (const [index, [method, route, body]] of asUnknown.entries()) {
        const expected = await app.call(method, route, { cookie, body });
        const actual = await app.call(method, route, { cookie, body: asUnseen[index][2] });
        expect(expected.status).toBe(400);
        expect([route, actual.status, actual.json]).toEqual([route, 400, expected.json]);
      }
    }
    // A new profile can't take a hidden big either.
    const account = await app.addAccount();
    const newcomer = await app.sessionCookie({ accountId: account.id });
    const profile = (bigId) =>
      app.call("POST", "me/profile", { cookie: newcomer, body: { name: "Nia New", bigId } });
    const unknown = await profile(UNKNOWN);
    expect(await profile(w.sam)).toEqual(expect.objectContaining({ json: unknown.json }));
    expect(unknown.status).toBe(400);
    // A stale version is reported first either way, as for any write.
    const stale = (id) =>
      app.call("PATCH", `ventures/${w.venture}`, {
        cookie,
        headers: { "If-Match": "99" },
        body: { founderIds: [id] },
      });
    const staleUnknown = await stale(UNKNOWN);
    expect(staleUnknown.status).toBe(409);
    expect((await stale(w.sam)).json).toEqual(staleUnknown.json);
  });

  it("refuses a link the member sends back even when it is stored", async () => {
    const w = await world();
    const sent = await w.app.call("PATCH", `ventures/${w.venture}`, {
      cookie: w.viewer.cookie,
      body: { founderIds: [w.peer, w.sam] },
    });
    expect(sent.status).toBe(400);
    expect(sent.json.error.fields).toEqual({ founderIds: "unknown or deleted record" });
  });

  it("keeps the stored links a member can't see in lists, bigs and placements", async () => {
    const w = await world();
    const { app } = w;
    const cookie = w.viewer.cookie;
    const stored = (collection, id) => app.store.get(collection, id);
    const me = w.viewer.person.id;

    const founders = await app.call("PATCH", `ventures/${w.venture}`, {
      cookie,
      body: { founderIds: [me] },
    });
    expect(founders.json.item.founderIds).toEqual([me]);
    expect((await stored("ventures", w.venture)).founderIds).toEqual([me, w.sam, w.gone]);
    const owners = await app.call("PATCH", `contacts/${w.contact}`, {
      cookie,
      body: { ownerIds: [] },
    });
    expect(owners.json.item.ownerIds).toEqual([]);
    expect((await stored("contacts", w.contact)).ownerIds).toEqual([w.sam]);
    await app.call("PATCH", `interactions/${w.interaction}`, {
      cookie,
      body: { personIds: [w.peer] },
    });
    expect((await stored("interactions", w.interaction)).personIds).toEqual([
      w.peer,
      w.gone,
      w.sam,
    ]);

    // A big the member can't see stays unless they name another.
    const cleared = await app.call("PATCH", "me/profile", { cookie, body: { bigId: null } });
    expect(cleared.json.person.bigId).toBeNull();
    expect((await stored("people", me)).bigId).toBe(w.sam);
    const moved = await app.call("PATCH", "me/profile", { cookie, body: { bigId: w.peer } });
    expect(moved.json.person.bigId).toBe(w.peer);
    expect((await stored("people", me)).bigId).toBe(w.peer);

    // Placements pair up by place, in order among equal places, and keep their hidden team
    // members; a stored placement the member leaves out goes with its links.
    const results = await app.call("PATCH", `competitions/${w.competition}`, {
      cookie,
      body: {
        placements: [
          { place: "2nd", personIds: [] },
          { place: "1st", personIds: [me] },
          { place: "3rd", personIds: [w.peer] },
        ],
      },
    });
    expect(results.json.item.placements.map((row) => [row.place, row.personIds])).toEqual([
      ["2nd", []],
      ["1st", [me]],
      ["3rd", [w.peer]],
    ]);
    const rows = (await stored("competitions", w.competition)).placements;
    expect(rows.map((row) => [row.place, row.personIds])).toEqual([
      ["2nd", [w.sam]],
      ["1st", [me, w.sam]],
      ["3rd", [w.peer]],
    ]);
  });

  it("are the admins' to make and drop as they like", async () => {
    const w = await world();
    const { app } = w;
    const cookie = w.admin.cookie;
    const linked = await app.call("POST", "ventures", {
      cookie,
      body: { name: "Admin Labs", founderIds: [w.sam] },
    });
    expect(linked.status).toBe(201);
    const dropped = await app.call("PATCH", `ventures/${w.venture}`, {
      cookie,
      body: { founderIds: [w.peer] },
    });
    expect(dropped.json.item.founderIds).toEqual([w.peer]);
    expect((await app.store.get("ventures", w.venture)).founderIds).toEqual([w.peer]);
  });
});
