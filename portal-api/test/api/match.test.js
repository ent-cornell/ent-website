import { describe, expect, it } from "vitest";
import { buildLineage, effectiveFamilies } from "../../lib/lineage.js";
import { WEIGHTS, match } from "../../lib/match.js";
import { BROTHER_PASSWORD, createTestApp } from "../helpers/app.js";

const person = (id, fields = {}) => ({ id, name: id, status: "active", ...fields });

const me = person("p_me00000000", {
  name: "Pat",
  status: "active",
  industries: ["Fintech", "Climate"],
  interests: ["Chess"],
  skills: ["Python"],
  college: "Engineering",
  majors: "Computer Science, Economics",
  lookingFor: "A mentor and seed funding for my startup",
  family: "Phoenix",
});

const people = [
  me,
  person("p_alum000000", {
    name: "Alex Alum",
    status: "alumni",
    industries: ["fintech"],
    openTo: ["mentoring"],
    bigId: "p_me00000000",
  }),
  person("p_twin000000", {
    name: "Taylor Twin",
    industries: ["Fintech", "Climate"],
    interests: ["chess"],
    skills: ["python"],
    college: " engineering ",
    majors: "Economics and Math",
  }),
  person("p_none000000", { name: "Nobody Shared", industries: ["Fashion"] }),
  person("p_hide000000", { name: "Hidden Twin", industries: ["Fintech"], hidden: true }),
  person("p_gone000000", {
    name: "Deleted Twin",
    industries: ["Fintech"],
    deletedAt: "2026-01-01",
  }),
];

const ventures = [
  { id: "v_one0000000", sectors: ["Fintech", "Education"], founderIds: ["p_me00000000"] },
  { id: "v_two0000000", sectors: ["Education", "Fintech"], founderIds: ["p_none000000"] },
  { id: "v_old0000000", sectors: ["AI"], founderIds: ["p_me00000000"], deletedAt: "2026-01-01" },
  { id: "v_ai00000000", sectors: ["AI"], founderIds: ["p_none000000"] },
];

const contacts = [
  {
    id: "c_vc00000000",
    name: "Vera VC",
    category: "investor",
    tags: ["FinTech", "Seed"],
    canHelpWith: "Fundraising and investor intros",
  },
  {
    id: "c_dnc0000000",
    name: "Do Not Call",
    category: "investor",
    tags: ["Fintech"],
    doNotContact: true,
  },
  { id: "c_off0000000", name: "Unrelated", category: "other", tags: ["Fashion"] },
];

describe("match", () => {
  const result = match({ person: me, people, contacts, ventures, limit: 12 });

  it("ranks people by explainable shared points", () => {
    expect(result.people).toEqual([
      {
        personId: "p_twin000000",
        score: 2 * WEIGHTS.industry + WEIGHTS.interest + WEIGHTS.skill + WEIGHTS.studies,
        reasons: [
          "Both in Fintech",
          "Both in Climate",
          "Both interested in Chess",
          "Both skilled in Python",
          "Same college (Engineering), both study Economics",
        ],
      },
      {
        personId: "p_alum000000",
        score: WEIGHTS.industry + WEIGHTS.goal + WEIGHTS.mentoring + WEIGHTS.family,
        reasons: [
          "Both in Fintech",
          "Open to mentoring",
          "Alum open to mentoring",
          "Both in the Phoenix family",
        ],
      },
      {
        personId: "p_none000000",
        score: 2 * WEIGHTS.venture,
        reasons: ["Both founded Fintech ventures", "Both founded Education ventures"],
      },
    ]);
  });

  it("leaves out the person, hidden and deleted people and anyone with nothing shared", () => {
    const ids = result.people.map((entry) => entry.personId);
    for (const id of ["p_me00000000", "p_hide000000", "p_gone000000"]) {
      expect(ids).not.toContain(id);
    }
  });

  it("ranks contacts on tags, what they can help with and their category", () => {
    expect(result.contacts).toEqual([
      {
        contactId: "c_vc00000000",
        score: WEIGHTS.industry + WEIGHTS.contactTopic + WEIGHTS.contactCategory,
        reasons: ["Tagged FinTech", "Can help with funding", "Investor / VC for funding"],
      },
    ]);
  });

  it("is deterministic, whatever order the records come in", () => {
    const shuffled = match({
      person: me,
      people: people.toReversed(),
      contacts: contacts.toReversed(),
      ventures: ventures.toReversed(),
      limit: 12,
    });
    expect(shuffled).toEqual(result);
    expect(match({ person: me, people, contacts, ventures, limit: 12 })).toEqual(result);
  });

  it("breaks ties by name, then id", () => {
    const tied = [
      me,
      person("p_b000000000", { name: "Bea", industries: ["Fintech"] }),
      person("p_a000000000", { name: "Ann", industries: ["Fintech"] }),
      person("p_c000000000", { name: "ann", industries: ["Fintech"] }),
    ];
    const ids = match({ person: me, people: tied, limit: 12 }).people.map(
      (entry) => entry.personId,
    );
    expect(ids).toEqual(["p_a000000000", "p_c000000000", "p_b000000000"]);
  });

  it("respects the limit", () => {
    expect(match({ person: me, people, contacts, ventures, limit: 1 }).people).toHaveLength(1);
  });

  it("counts what two people study as one point, naming what matched", () => {
    expect(WEIGHTS.studies).toBe(1);
    const studies = (fields) =>
      match({ person: me, people: [person("p_peer000000", fields)], limit: 12 }).people;
    // Classmates in the same college and two majors still share only one point.
    expect(studies({ college: "Engineering", majors: "Economics; Computer Science" })).toEqual([
      {
        personId: "p_peer000000",
        score: 1,
        reasons: ["Same college (Engineering), both study Computer Science, Economics"],
      },
    ]);
    expect(studies({ college: "Engineering" })[0]).toMatchObject({
      score: 1,
      reasons: ["Same college: Engineering"],
    });
    expect(studies({ college: "Arts", majors: "economics" })[0]).toMatchObject({
      score: 1,
      reasons: ["Both study Economics"],
    });
    expect(studies({ college: "Arts", majors: "History" })).toEqual([]);
  });

  it("ignores answers named like Object.prototype keys", () => {
    const seeker = { ...me, lookingFor: "a mentor" };
    const odd = [person("p_odd0000000", { openTo: ["constructor", "toString"] })];
    expect(match({ person: seeker, people: odd, limit: 12 }).people).toEqual([]);
    const contact = { id: "c_odd0000000", name: "Odd", category: "constructor", tags: [] };
    expect(match({ person: seeker, contacts: [contact], limit: 12 }).contacts).toEqual([]);
  });

  it("offers mentoring only from alumni to active brothers", () => {
    const alum = { ...me, status: "alumni" };
    const reasons = match({ person: alum, people, limit: 12 }).people.flatMap(
      (entry) => entry.reasons,
    );
    expect(reasons).not.toContain("Alum open to mentoring");
  });
});

describe("lineage", () => {
  const family = [
    person("p_root000000", { name: "Root", family: "Phoenix" }),
    person("p_kid0000000", { name: "Kid", bigId: "p_root000000" }),
    person("p_grand00000", { name: "Grand", bigId: "p_kid0000000" }),
    person("p_solo000000", { name: "Solo" }),
    person("p_own0000000", { name: "Own", bigId: "p_root000000", family: "Dragon" }),
  ];
  const rows = [
    { id: "p_root000000", bigId: null, depth: 0, rootId: "p_root000000" },
    { id: "p_kid0000000", bigId: "p_root000000", depth: 1, rootId: "p_root000000" },
    { id: "p_grand00000", bigId: "p_kid0000000", depth: 2, rootId: "p_root000000" },
    { id: "p_own0000000", bigId: "p_root000000", depth: 1, rootId: "p_root000000" },
  ];

  it("inherits family names down the line, a person's own name winning", () => {
    expect(Object.fromEntries(effectiveFamilies(family))).toEqual({
      p_root000000: "Phoenix",
      p_kid0000000: "Phoenix",
      p_grand00000: "Phoenix",
      p_solo000000: null,
      p_own0000000: "Dragon",
    });
  });

  it("survives a loop", () => {
    const loop = [
      person("p_a000000000", { bigId: "p_b000000000" }),
      person("p_b000000000", { bigId: "p_a000000000" }),
    ];
    expect(effectiveFamilies(loop).get("p_a000000000")).toBeNull();
  });

  it("builds nodes and families for the visible people", () => {
    const visible = family.filter((entry) => entry.id !== "p_grand00000");
    const { nodes, families } = buildLineage({ people: visible, rows });
    expect(nodes.map((node) => [node.id, node.depth, node.rootId, node.family])).toEqual([
      ["p_root000000", 0, "p_root000000", "Phoenix"],
      ["p_solo000000", 0, "p_solo000000", null],
      ["p_kid0000000", 1, "p_root000000", "Phoenix"],
      ["p_own0000000", 1, "p_root000000", "Dragon"],
    ]);
    expect(Object.keys(nodes[0]).sort()).toEqual(
      ["bigId", "depth", "family", "id", "name", "photo", "pledgeClass", "rootId", "status"].sort(),
    );
    expect(families).toEqual([
      { name: "Phoenix", rootIds: ["p_root000000"], size: 2 },
      { name: "Dragon", rootIds: ["p_root000000"], size: 1 },
    ]);
  });

  it("never shows a hidden person's id, even as someone's big or root", () => {
    const crew = [
      person("p_top0000000", { name: "Top", family: "Phoenix" }),
      person("p_hid0000000", { name: "Hidden", bigId: "p_top0000000", hidden: true }),
      person("p_low0000000", { name: "Low", bigId: "p_hid0000000" }),
      person("p_lower00000", { name: "Lower", bigId: "p_low0000000" }),
      person("p_hroot00000", { name: "Hidden Root", hidden: true }),
      person("p_orph000000", { name: "Orphan", bigId: "p_hroot00000" }),
    ];
    const tree = [
      { id: "p_top0000000", bigId: null, depth: 0, rootId: "p_top0000000" },
      { id: "p_hid0000000", bigId: "p_top0000000", depth: 1, rootId: "p_top0000000" },
      { id: "p_low0000000", bigId: "p_hid0000000", depth: 2, rootId: "p_top0000000" },
      { id: "p_lower00000", bigId: "p_low0000000", depth: 3, rootId: "p_top0000000" },
      { id: "p_hroot00000", bigId: null, depth: 0, rootId: "p_hroot00000" },
      { id: "p_orph000000", bigId: "p_hroot00000", depth: 1, rootId: "p_hroot00000" },
    ];
    const visible = crew.filter((entry) => !entry.id.startsWith("p_h"));
    const shown = buildLineage({ people: visible, rows: tree });
    expect(shown.nodes.map((node) => [node.id, node.bigId, node.depth, node.rootId])).toEqual([
      ["p_low0000000", null, 0, "p_low0000000"],
      ["p_orph000000", null, 0, "p_orph000000"],
      ["p_top0000000", null, 0, "p_top0000000"],
      ["p_lower00000", "p_low0000000", 1, "p_low0000000"],
    ]);
    // Family names pass down only through people the viewer can see, as in GET /match: below
    // the hidden person the line has no family name.
    expect(shown.nodes.map((node) => [node.id, node.family])).toEqual([
      ["p_low0000000", null],
      ["p_orph000000", null],
      ["p_top0000000", "Phoenix"],
      ["p_lower00000", null],
    ]);
    expect(shown.families).toEqual([{ name: "Phoenix", rootIds: ["p_top0000000"], size: 1 }]);
    expect(JSON.stringify(shown)).not.toMatch(/p_hid0000000|p_hroot00000/);

    // An admin sees the tree as the database walked it, family names through everyone.
    const all = buildLineage({ people: crew, rows: tree });
    expect(all.families).toEqual([{ name: "Phoenix", rootIds: ["p_top0000000"], size: 4 }]);
    expect(all.nodes.map((node) => [node.id, node.bigId, node.depth, node.rootId])).toEqual(
      tree
        .map((row) => [row.id, row.bigId, row.depth, row.rootId])
        .sort((a, b) => a[2] - b[2] || a[0].localeCompare(b[0])),
    );
  });
});

describe("GET /match and GET /lineage", () => {
  async function seeded() {
    const app = await createTestApp();
    const viewer = await app.member({
      person: { name: "Viewer", industries: ["AI"], lookingFor: "a cofounder" },
    });
    const peer = await app.addPerson({ name: "Peer", industries: ["AI"], openTo: ["cofounder"] });
    await app.addRecord("contacts", { name: "Investor", tags: ["AI"], category: "investor" });
    return { app, viewer, peer };
  }

  it("gives a member their own matches by default", async () => {
    const { app, viewer, peer } = await seeded();
    const { json } = await app.call("GET", "match", { cookie: viewer.cookie });
    expect(json.person.id).toBe(viewer.person.id);
    expect(json.people).toEqual([
      {
        personId: peer.id,
        score: WEIGHTS.industry + WEIGHTS.goal,
        reasons: ["Both in AI", "Open to finding a cofounder"],
      },
    ]);
    expect(json.contacts).toEqual([expect.objectContaining({ reasons: ["Tagged AI"] })]);
  });

  it("needs an explicit personId for the shared passwords", async () => {
    const { app, peer } = await seeded();
    const cookie = await app.login(BROTHER_PASSWORD);
    const missing = await app.call("GET", "match", { cookie });
    expect(missing.status).toBe(400);
    expect(missing.json.error.fields).toEqual({ personId: "required" });
    const given = await app.call("GET", `match?personId=${peer.id}&limit=1`, { cookie });
    expect(given.status).toBe(200);
    expect(given.json.person.id).toBe(peer.id);
  });

  it("validates limit and personId", async () => {
    const { app, viewer } = await seeded();
    const { cookie } = viewer;
    for (const query of ["limit=0", "limit=51", "limit=two"]) {
      expect((await app.call("GET", `match?${query}`, { cookie })).status).toBe(400);
    }
    expect((await app.call("GET", "match?personId=p_zzzzzzzzzz", { cookie })).status).toBe(404);
    expect((await app.call("GET", "match?personId=v_zzzzzzzzzz", { cookie })).status).toBe(404);
  });

  it("serves the lineage map", async () => {
    const { app, viewer, peer } = await seeded();
    await app.store.update("people", peer.id, { bigId: viewer.person.id, family: "Atlas" }, {});
    const { json } = await app.call("GET", "lineage", { cookie: viewer.cookie });
    expect(json.nodes.map((node) => [node.id, node.depth, node.rootId])).toEqual([
      [viewer.person.id, 0, viewer.person.id],
      [peer.id, 1, viewer.person.id],
    ]);
    expect(json.families).toEqual([{ name: "Atlas", rootIds: [viewer.person.id], size: 1 }]);
  });

  it("keeps hidden people out of the lineage map for everyone but admins", async () => {
    const { app, viewer, peer } = await seeded();
    const hidden = await app.addPerson({ name: "Hidden Big", hidden: true });
    await app.store.update("people", peer.id, { bigId: hidden.id }, {});
    await app.store.update("people", hidden.id, { bigId: viewer.person.id }, {});
    for (const cookie of [viewer.cookie, await app.login(BROTHER_PASSWORD)]) {
      const { json } = await app.call("GET", "lineage", { cookie });
      expect(JSON.stringify(json)).not.toContain(hidden.id);
      expect(json.nodes.find((node) => node.id === peer.id)).toMatchObject({
        bigId: null,
        depth: 0,
        rootId: peer.id,
      });
    }
  });
});
