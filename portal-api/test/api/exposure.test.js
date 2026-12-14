import { describe, expect, it } from "vitest";
import { passwordPrincipal } from "../../lib/auth/principal.js";
import { SCHEMA } from "../../lib/schema.js";
import { serializeAccount, stripMembersOnly } from "../../lib/serialize.js";
import { BROTHER_PASSWORD, createTestApp } from "../helpers/app.js";

const MEMBERS_ONLY = {
  people: ["email", "netid", "lookingFor"],
  ventures: ["deckUrl", "funding", "lookingFor"],
  contacts: ["email", "notes"],
};

// Anything members-only, found anywhere in a response body.
const SECRETS = [
  "pat.private@example.com",
  "pat123",
  "a mentor in fintech",
  "contact.private@example.com",
  "Met at",
  "deck.example",
  "Pre-seed, 50k",
  "Two design partners",
];

async function seed() {
  const app = await createTestApp();
  const big = await app.addPerson({
    name: "Big Brother",
    email: "big.private@example.com",
    family: "Phoenix",
    industries: ["Fintech"],
    openTo: ["mentoring"],
    status: "alumni",
  });
  const pat = await app.addPerson({
    name: "Pat Brother",
    email: "pat.private@example.com",
    netid: "pat123",
    bigId: big.id,
    industries: ["Fintech"],
    lookingFor: "a mentor in fintech",
  });
  const hidden = await app.addPerson({
    name: "Hidden Person",
    hidden: true,
    industries: ["Fintech"],
  });
  const deleted = await app.addPerson({ name: "Deleted Person", industries: ["Fintech"] });
  await app.store.softDelete("people", deleted.id, { actor: "Seed" });
  const contact = await app.addRecord("contacts", {
    name: "Casey Investor",
    email: "contact.private@example.com",
    notes: "Met at the spring trek",
    tags: ["Fintech"],
    category: "investor",
  });
  const venture = await app.addRecord("ventures", {
    name: "Quillmark Labs",
    founderIds: [pat.id],
    deckUrl: "https://deck.example/quillmark",
    funding: "Pre-seed, 50k",
    lookingFor: "Two design partners",
  });
  const brother = await app.login(BROTHER_PASSWORD);
  const member = await app.member({ person: { name: "Viewer" } });
  return { app, big, pat, hidden, deleted, contact, venture, brother, member };
}

function expectNoSecrets(json) {
  const text = JSON.stringify(json);
  for (const secret of SECRETS) expect(text).not.toContain(secret);
}

describe("members-only fields", () => {
  it("match what schema.js marks", () => {
    const marked = Object.fromEntries(
      Object.entries(SCHEMA)
        .map(([collection, { fields }]) => [
          collection,
          Object.keys(fields).filter((key) => fields[key].membersOnly),
        ])
        .filter(([, keys]) => keys.length > 0),
    );
    expect(marked).toEqual(MEMBERS_ONLY);
  });

  it("are stripped inside objects too", () => {
    const schema = {
      things: {
        fields: {
          name: { type: "string" },
          rows: { type: "objects", fields: { a: { type: "string" }, b: { membersOnly: true } } },
        },
      },
    };
    const record = { name: "x", rows: [{ a: 1, b: 2 }], extra: true };
    expect(stripMembersOnly("things", record, schema)).toEqual({
      name: "x",
      rows: [{ a: 1 }],
      extra: true,
    });
  });

  it("never reach the brother password: bootstrap", async () => {
    const { app, brother, pat, contact, venture } = await seed();
    const { json } = await app.call("GET", "bootstrap", { cookie: brother });
    expectNoSecrets(json);
    const person = json.people.find((item) => item.id === pat.id);
    expect(person).not.toHaveProperty("email");
    expect(person).not.toHaveProperty("lookingFor");
    expect(json.contacts.find((item) => item.id === contact.id)).not.toHaveProperty("notes");
    const shown = json.ventures.find((item) => item.id === venture.id);
    for (const key of MEMBERS_ONLY.ventures) expect(shown).not.toHaveProperty(key);
    expect(json).toMatchObject({ kind: "password", role: "reader", account: null, person: null });
  });

  it("never reach the brother password: list and get", async () => {
    const { app, brother, pat, contact, venture } = await seed();
    const routes = [
      "people",
      `people/${pat.id}`,
      "contacts",
      `contacts/${contact.id}`,
      "ventures",
      `ventures/${venture.id}`,
    ];
    for (const route of routes) {
      const result = await app.call("GET", route, { cookie: brother });
      expect(result.status).toBe(200);
      expectNoSecrets(result.json);
    }
  });

  it("never reach the brother password: lineage and match", async () => {
    const { app, brother, pat } = await seed();
    const lineage = await app.call("GET", "lineage", { cookie: brother });
    expectNoSecrets(lineage.json);
    const match = await app.call("GET", `match?personId=${pat.id}`, { cookie: brother });
    expect(match.status).toBe(200);
    expectNoSecrets(match.json);
    expect(match.json.person).not.toHaveProperty("email");
  });

  it("reach signed-in members", async () => {
    const { app, member, pat, contact, venture } = await seed();
    const person = await app.call("GET", `people/${pat.id}`, { cookie: member.cookie });
    expect(person.json.item).toMatchObject({
      email: "pat.private@example.com",
      netid: "pat123",
      lookingFor: "a mentor in fintech",
    });
    const quillmark = await app.call("GET", `ventures/${venture.id}`, { cookie: member.cookie });
    expect(quillmark.json.item).toMatchObject({
      deckUrl: "https://deck.example/quillmark",
      funding: "Pre-seed, 50k",
      lookingFor: "Two design partners",
    });
    const casey = await app.call("GET", `contacts/${contact.id}`, { cookie: member.cookie });
    expect(casey.json.item.notes).toBe("Met at the spring trek");
  });
});

describe("hidden and deleted people", () => {
  it("are left out for the brother password and members", async () => {
    const { app, brother, member, hidden, deleted } = await seed();
    for (const cookie of [brother, member.cookie]) {
      const bootstrap = await app.call("GET", "bootstrap", { cookie });
      const ids = bootstrap.json.people.map((person) => person.id);
      expect(ids).not.toContain(hidden.id);
      expect(ids).not.toContain(deleted.id);
      expect(bootstrap.json.lineage.nodes.map((node) => node.id)).not.toContain(hidden.id);
      for (const id of [hidden.id, deleted.id]) {
        expect((await app.call("GET", `people/${id}`, { cookie })).status).toBe(404);
      }
      const match = await app.call("GET", `match?personId=${member.person.id}`, { cookie });
      const matched = match.json.people.map((entry) => entry.personId);
      expect(matched).not.toContain(hidden.id);
      expect(matched).not.toContain(deleted.id);
    }
  });

  it("are visible to admins, and deleted ones only on admin endpoints", async () => {
    const { app, hidden, deleted } = await seed();
    const { cookie } = await app.adminAccount();
    const people = await app.call("GET", "people", { cookie });
    const ids = people.json.items.map((person) => person.id);
    expect(ids).toContain(hidden.id);
    expect(ids).not.toContain(deleted.id);
    const trash = await app.call("GET", "admin/deleted", { cookie });
    expect(trash.json.items).toEqual([
      expect.objectContaining({
        collection: "people",
        item: expect.objectContaining({ id: deleted.id }),
      }),
    ]);
  });

  it("include a member's own hidden profile", async () => {
    const app = await createTestApp();
    const { person, cookie } = await app.member({ person: { hidden: true } });
    expect((await app.call("GET", `people/${person.id}`, { cookie })).status).toBe(200);
    const me = await app.call("GET", "me", { cookie });
    expect(me.json.person.id).toBe(person.id);
  });
});

describe("accounts", () => {
  const stored = {
    id: "a_abcdefghij",
    googleSub: "109876543210",
    email: "member@example.com",
    emailVerified: true,
    name: "Member",
    pictureUrl: null,
    personId: null,
    role: "member",
    status: "active",
    verifiedVia: "invite",
    requestNote: "note",
    invitePledgeClass: "Xi",
    createdAt: "2026-12-01T00:00:00.000Z",
    updatedAt: "2026-12-01T00:00:00.000Z",
    lastLoginAt: null,
    version: 1,
  };

  it("show the Google sub only to admins and the email only to the account and admins", () => {
    const self = { kind: "account", role: "member", status: "active", account: stored };
    const other = {
      kind: "account",
      role: "member",
      status: "active",
      account: { id: "a_other00000" },
    };
    const admin = { kind: "admin", role: "admin", status: "active", account: null };
    expect(serializeAccount(stored, admin)).toEqual(stored);
    expect(serializeAccount(stored, self)).not.toHaveProperty("googleSub");
    expect(serializeAccount(stored, self).email).toBe("member@example.com");
    const seen = serializeAccount(stored, other);
    expect(seen).not.toHaveProperty("email");
    expect(seen).not.toHaveProperty("requestNote");
    expect(seen).not.toHaveProperty("invitePledgeClass");
    expect(serializeAccount(stored, passwordPrincipal({}))).not.toHaveProperty("email");
  });

  it("come back from /me without the Google sub", async () => {
    const app = await createTestApp();
    const { cookie } = await app.member();
    const me = await app.call("GET", "me", { cookie });
    expect(me.json.account).not.toHaveProperty("googleSub");
    expect(me.json.account.email).toMatch(/@example\.com$/);
  });
});
