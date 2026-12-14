import { createHash, randomBytes } from "node:crypto";
import { describe, expect, it } from "vitest";
import { COLLECTIONS } from "../../lib/schema.js";
import { complete, fieldsOf, minimal, newId, testDatabase } from "./helpers.js";

const db = testDatabase();

// An export-shaped file listed in reverse dependency order, with a big who appears after
// their little.
function sampleFile() {
  const little = minimal("people", { name: "Little Example" });
  const big = minimal("people", { name: "Big Example" });
  little.bigId = big.id;
  const contact = minimal("contacts", { ownerIds: [big.id, little.id] });
  const venture = minimal("ventures", { founderIds: [little.id, big.id] });
  const placements = [{ place: "1st", ventureId: venture.id, personIds: [little.id] }];
  return {
    resources: [minimal("resources")],
    competitions: [minimal("competitions", { judgeIds: [contact.id], placements })],
    interactions: [minimal("interactions", { contactIds: [contact.id], personIds: [big.id] })],
    ventures: [venture],
    contacts: [contact],
    people: [little, big],
    classes: [minimal("classes", { name: "Omicron" })],
  };
}

function counts(inserted, updated, skipped = {}) {
  return Object.fromEntries(
    COLLECTIONS.map((collection) => [
      collection,
      {
        inserted: inserted[collection] ?? 0,
        updated: updated[collection] ?? 0,
        skipped: skipped[collection] ?? 0,
      },
    ]),
  );
}

const ONE_EACH = { resources: 1, competitions: 1, interactions: 1, ventures: 1, contacts: 1 };

// What survives an export and import: the fields and the system fields the file keeps.
function portable(record) {
  const { createdAt, createdBy, createdByPersonId, deletedAt } = record;
  const extra = "enrichedFields" in record ? { enrichedFields: record.enrichedFields } : {};
  const reviewed = "reviewedAt" in record ? { reviewedAt: record.reviewedAt } : {};
  const approved =
    "siteApprovedAt" in record
      ? { siteApprovedAt: record.siteApprovedAt, siteApprovedBy: record.siteApprovedBy }
      : {};
  return {
    id: record.id,
    ...fieldsOf(record),
    createdAt,
    createdBy,
    createdByPersonId,
    deletedAt,
    ...extra,
    ...reviewed,
    ...approved,
  };
}

async function snapshot() {
  const { collections } = await db.store.exportAll();
  return Object.fromEntries(
    Object.entries(collections).map(([name, records]) => [name, records.map(portable)]),
  );
}

describe("importCollections", () => {
  it("imports in dependency order whatever order the file uses", async () => {
    const { store } = db;
    const file = sampleFile();
    const result = await store.importCollections(file, { actor: "Importer" });
    expect(result).toEqual(counts({ ...ONE_EACH, people: 2, classes: 1 }, {}));

    const [little, big] = file.people;
    expect(await store.get("people", little.id)).toMatchObject({
      bigId: big.id,
      createdBy: "Importer",
      updatedBy: "Importer",
    });
    const [venture] = file.ventures;
    expect((await store.get("ventures", venture.id)).founderIds).toEqual([little.id, big.id]);
    expect((await store.get("contacts", file.contacts[0].id)).ownerIds).toEqual([
      big.id,
      little.id,
    ]);
    const [competition] = file.competitions;
    expect((await store.get("competitions", competition.id)).placements).toEqual(
      competition.placements,
    );
    expect(await store.lineage()).toHaveLength(2);
  });

  it("updates in place when the same file comes again", async () => {
    const { store } = db;
    const file = sampleFile();
    await store.importCollections(file, { actor: "Importer" });
    const before = await snapshot();
    const again = await store.importCollections(file, { actor: "Importer" });
    expect(again).toEqual(counts({}, { ...ONE_EACH, people: 2, classes: 1 }));
    expect(await snapshot()).toEqual(before);
    const { rows } = await db.sql.query("select count(*)::int as n from venture_founders");
    expect(rows[0].n).toBe(2);
  });

  it("rolls everything back when a link is bad", async () => {
    const { store } = db;
    const file = sampleFile();
    const missing = newId("people");
    const [venture] = file.ventures;
    venture.founderIds = [missing];
    await expect(store.importCollections(file)).rejects.toMatchObject({
      code: "invalid",
      details: {
        collection: "ventures",
        id: venture.id,
        field: "founderIds",
        ids: [missing],
        reason: "invalid_ref",
      },
    });
    for (const collection of COLLECTIONS) expect(await store.list(collection)).toEqual([]);
  });

  it("refuses a big who is not in the file or the database", async () => {
    const file = sampleFile();
    const [little] = file.people;
    little.bigId = newId("people");
    await expect(db.store.importCollections(file)).rejects.toMatchObject({
      code: "invalid",
      details: { collection: "people", id: little.id, field: "bigId", reason: "invalid_ref" },
    });
    expect(await db.store.list("people")).toEqual([]);
  });

  it("refuses a lineage loop in the file", async () => {
    const a = minimal("people");
    const b = minimal("people", { bigId: a.id });
    a.bigId = b.id;
    await expect(db.store.importCollections({ people: [a, b] })).rejects.toMatchObject({
      code: "invalid",
      details: { collection: "people", field: "bigId", reason: "lineage_cycle" },
    });
    expect(await db.store.list("people")).toEqual([]);
  });

  it("moves bigs around without tripping over the tree it replaces", async () => {
    const { store } = db;
    const a = minimal("people", { name: "A" });
    const b = minimal("people", { name: "B", bigId: a.id });
    await store.importCollections({ people: [a, b] });
    // The file turns the pair around: b becomes the big and a the little.
    await store.importCollections({
      people: [
        { ...b, bigId: null },
        { ...a, bigId: b.id },
      ],
    });
    expect((await store.get("people", a.id)).bigId).toBe(b.id);
    expect((await store.get("people", b.id)).bigId).toBeNull();
  });

  it("accepts enrichedFields and keeps the file's history fields", async () => {
    const { store } = db;
    const person = {
      ...minimal("people", {
        linkedin: "https://example.com/in/ada",
        currentCompany: "Example Co",
      }),
      enrichedFields: ["linkedin", "currentCompany"],
      createdAt: "2025-09-01T12:00:00.000Z",
      createdBy: "Original Author",
      reviewedAt: "2026-01-15T08:30:00.000Z",
      deletedAt: "2026-02-01T00:00:00.000Z",
      updatedAt: "2026-02-01T00:00:00.000Z",
      updatedBy: "Someone",
      version: 7,
      claimed: true,
    };
    await store.importCollections({ people: [person] }, { actor: "Importer" });
    const stored = await store.get("people", person.id, { includeDeleted: true });
    expect(stored).toMatchObject({
      enrichedFields: ["linkedin", "currentCompany"],
      createdAt: person.createdAt,
      createdBy: "Original Author",
      reviewedAt: person.reviewedAt,
      deletedAt: person.deletedAt,
      updatedBy: "Importer",
      version: 1,
      claimed: false,
    });
  });

  it("leaves records deleted in the database alone, counting them as skipped", async () => {
    const { store } = db;
    const big = await store.create("people", minimal("people", { name: "Big Example" }));
    const person = await store.create("people", minimal("people", { name: "Gone Example" }));
    await store.softDelete("people", person.id, { actor: "Admin" });
    const file = {
      people: [
        { id: person.id, name: "Back Again", status: "active", bigId: big.id },
        { id: big.id, headline: "Still here" },
      ],
    };
    const result = await store.importCollections(file, { actor: "Importer" });
    expect(result).toEqual(counts({}, { people: 1 }, { people: 1 }));
    expect(await store.get("people", person.id, { includeDeleted: true })).toMatchObject({
      name: "Gone Example",
      bigId: null,
      updatedBy: "Admin",
    });
    expect(await store.get("people", big.id)).toMatchObject({ headline: "Still here" });
  });

  it("keeps who created a new record, name and person, and resets who changed it last", async () => {
    const { store } = db;
    const author = minimal("people", { name: "Author Example" });
    const venture = {
      ...minimal("ventures"),
      createdBy: "Author Example",
      createdByPersonId: author.id,
      updatedBy: "Author Example",
      updatedByPersonId: author.id,
    };
    await store.importCollections({ people: [author], ventures: [venture] }, { actor: "Importer" });
    expect(await store.get("ventures", venture.id)).toMatchObject({
      createdBy: "Author Example",
      createdByPersonId: author.id,
      updatedBy: "Importer",
      updatedByPersonId: null,
    });

    // A record that exists keeps its own author; the import's change has no person.
    const edited = await store.update(
      "ventures",
      venture.id,
      { tagline: "Edited" },
      { actor: "Author Example", actorPersonId: author.id },
    );
    expect(edited.updatedByPersonId).toBe(author.id);
    const again = { ...venture, createdBy: "Someone Else", createdByPersonId: newId("people") };
    await store.importCollections({ ventures: [again] }, { actor: "Importer" });
    expect(await store.get("ventures", venture.id)).toMatchObject({
      createdBy: "Author Example",
      createdByPersonId: author.id,
      updatedBy: "Importer",
      updatedByPersonId: null,
    });
  });

  it("makes a member who imports the author of what they change, by person and account", async () => {
    const { store } = db;
    const importer = await store.create("people", minimal("people", { name: "Imp Example" }));
    const account = await store.accounts.create({
      googleSub: "g-importer",
      email: "importer@example.com",
      emailVerified: true,
    });
    const author = { actor: "Imp Example", actorPersonId: importer.id, actorAccountId: account.id };
    const existing = await store.create("resources", minimal("resources"), { actor: "Author" });
    const fresh = minimal("resources");
    const named = { ...minimal("resources"), createdBy: "Old Author" };
    await store.importCollections(
      { resources: [fresh, named, { ...existing, title: "Changed" }] },
      author,
    );
    expect(await store.get("resources", fresh.id)).toMatchObject({
      createdBy: "Imp Example",
      createdByPersonId: importer.id,
      updatedBy: "Imp Example",
      updatedByPersonId: importer.id,
    });
    expect(await store.get("resources", named.id)).toMatchObject({
      createdBy: "Old Author",
      createdByPersonId: null,
      updatedByPersonId: importer.id,
    });
    expect(await store.get("resources", existing.id)).toMatchObject({
      title: "Changed",
      createdBy: "Author",
      createdByPersonId: null,
      updatedBy: "Imp Example",
      updatedByPersonId: importer.id,
    });
  });

  it("takes the author's person only with the author's name, and refuses a bad one", async () => {
    const { store } = db;
    const alone = { ...minimal("resources"), createdByPersonId: newId("people") };
    await store.importCollections({ resources: [alone] }, { actor: "Importer" });
    expect(await store.get("resources", alone.id)).toMatchObject({
      createdBy: "Importer",
      createdByPersonId: null,
    });
    const bad = { ...minimal("resources"), createdBy: "Someone", createdByPersonId: "someone" };
    await expect(store.importCollections({ resources: [bad] })).rejects.toMatchObject({
      code: "invalid",
      details: { collection: "resources", id: bad.id, field: "createdByPersonId" },
    });
  });

  it("keeps an existing record's creation and review, whatever the file says", async () => {
    const { store } = db;
    const person = await store.create("people", minimal("people"), { actor: "Author" });
    const reviewed = await store.people.setReviewed(person.id, { actor: "Author" });
    const file = {
      people: [
        {
          id: person.id,
          headline: "From the file",
          createdAt: "2020-01-01T00:00:00.000Z",
          createdBy: "Someone Else",
          reviewedAt: null,
        },
      ],
    };
    await store.importCollections(file, { actor: "Importer" });
    expect(await store.get("people", person.id)).toMatchObject({
      headline: "From the file",
      createdAt: person.createdAt,
      createdBy: "Author",
      reviewedAt: reviewed.reviewedAt,
    });
  });

  it("merges a partial record into the one already stored", async () => {
    const { store } = db;
    const person = await store.create(
      "people",
      minimal("people", { headline: "Kept", email: "ada@example.com" }),
    );
    const enrichment = {
      id: person.id,
      linkedin: "https://example.com/in/ada",
      enrichedFields: ["linkedin"],
    };
    await store.importCollections({ people: [enrichment] }, { actor: "Enrichment" });
    expect(await store.get("people", person.id)).toMatchObject({
      name: person.name,
      headline: "Kept",
      email: "ada@example.com",
      linkedin: "https://example.com/in/ada",
      enrichedFields: ["linkedin"],
      createdAt: person.createdAt,
    });
    // A new record still needs its required fields.
    const stranger = { id: newId("people"), linkedin: "https://example.com/in/someone" };
    await expect(store.importCollections({ people: [stranger] })).rejects.toMatchObject({
      code: "invalid",
      details: {
        collection: "people",
        id: stranger.id,
        fields: ["name", "status"],
        reason: "required",
      },
    });
  });

  it("refuses files it cannot trust, naming the record and never a value", async () => {
    const { store } = db;
    const person = minimal("people");
    const cases = [
      [{ members: [] }, { reason: "unknown_collection", collections: ["members"] }],
      [{ people: { [person.id]: person } }, { collection: "people" }],
      [{ people: [{ ...person, secretNote: "x" }] }, { id: person.id, fields: ["secretNote"] }],
      [{ people: [{ ...person, id: "p_BAD" }] }, { id: "p_BAD", reason: "bad_id" }],
      [{ ventures: [{ ...minimal("ventures"), reviewedAt: null }] }, { fields: ["reviewedAt"] }],
      [{ ventures: [{ ...minimal("ventures"), claimed: false }] }, { fields: ["claimed"] }],
      [{ people: [person, person] }, { id: person.id, reason: "duplicate_id" }],
      [{ people: [{ ...person, gradYear: "2027" }] }, { field: "gradYear", reason: "type" }],
      [{ people: [{ ...person, createdAt: "yesterday" }] }, { field: "createdAt", reason: "type" }],
      // Keys of Object.prototype are unknown fields like any other.
      [{ people: [{ ...person, toString: "x" }] }, { id: person.id, fields: ["toString"] }],
      [
        { people: [{ ...person, constructor: "2026-01-01T00:00:00.000Z" }] },
        { id: person.id, fields: ["constructor"] },
      ],
      [{ people: ["not a record"] }, { collection: "people", reason: "shape" }],
      [null, { reason: "shape" }],
    ];
    for (const [file, details] of cases) {
      const error = await store.importCollections(file).catch((caught) => caught);
      expect(error).toMatchObject({ code: "invalid", details });
      expect(JSON.stringify(error.details)).not.toContain("Ada Example");
    }
    expect(await store.list("people")).toEqual([]);
  });

  it("refuses two people with the same email", async () => {
    const a = minimal("people", { email: "same@example.com" });
    const b = minimal("people", { email: "SAME@example.com" });
    await expect(db.store.importCollections({ people: [a, b] })).rejects.toMatchObject({
      code: "invalid",
      details: { collection: "people", id: b.id, field: "email", reason: "conflict" },
    });
  });
});

describe("exportAll", () => {
  it("round-trips through importCollections", async () => {
    const { store } = db;
    const people = [minimal("people", { name: "Big" }), minimal("people", { name: "Second" })];
    for (const person of people) await store.create("people", person, { actor: "Ada" });
    // Written by a member, so each record also names the person who wrote it.
    const ada = { actor: "Ada", actorPersonId: people[0].id };
    const contact = await store.create("contacts", minimal("contacts"), ada);
    // Approved for entcornell.com by an admin: the approval comes back with its time and name.
    const venture = await store.create(
      "ventures",
      minimal("ventures", { showOnSite: true, siteApproved: true }),
      { actor: "Ada Admin" },
    );
    const links = {
      people: people.map((person) => person.id),
      contacts: [contact.id],
      ventures: [venture.id],
    };
    for (const collection of COLLECTIONS) {
      await store.create(collection, complete(collection, links), ada);
    }
    await store.softDelete("people", people[1].id, { actor: "Admin" });
    await store.people.setReviewed(people[0].id);

    const exported = await store.exportAll();
    const before = await snapshot();
    expect(before.people.some((person) => person.deletedAt)).toBe(true);
    expect(before.ventures.find((item) => item.id === venture.id)).toMatchObject({
      siteApprovedAt: venture.siteApprovedAt,
      siteApprovedBy: "Ada Admin",
    });
    const tables = COLLECTIONS.map((collection) =>
      collection === "classes" ? "pledge_classes" : collection,
    );
    await db.sql.query(`truncate ${tables.join(", ")} cascade`);

    await store.importCollections(JSON.parse(JSON.stringify(exported.collections)), {
      actor: "Restore",
    });
    // The approval, unchanged since in the file, stays current: its time moves up to the
    // import's write, so the venture doesn't read as changed since approval.
    const after = await snapshot();
    const restored = after.ventures.find((item) => item.id === venture.id);
    const stored = await store.get("ventures", venture.id);
    expect(restored.siteApprovedAt >= venture.siteApprovedAt).toBe(true);
    expect(stored.siteApprovedAt >= stored.updatedAt).toBe(true);
    restored.siteApprovedAt = venture.siteApprovedAt;
    expect(after).toEqual(before);
  });

  it("carries no secrets: password hashes, Google subjects, token hashes or photo bytes", async () => {
    const { store } = db;
    const person = await store.create("people", minimal("people"));
    const googleSub = "109876543210987654321";
    await store.accounts.create({
      googleSub,
      email: "ada@example.com",
      emailVerified: true,
      personId: person.id,
      status: "active",
    });
    const tokenHash = createHash("sha256").update("token").digest("hex");
    const expiresAt = new Date(Date.now() + 86_400_000);
    await store.invites.create({ tokenHash, label: "Invite", maxUses: 1, expiresAt });
    const passwordHash = "scrypt:16384:8:1:c2VjcmV0c2FsdA:c2VjcmV0aGFzaA";
    await store.settings.set({ passwordHash, adminPasswordHash: `${passwordHash}x` });
    const bytes = randomBytes(64);
    await store.photos.put({
      id: randomBytes(16).toString("base64url"),
      contentType: "image/png",
      bytes,
    });

    const exported = await store.exportAll();
    expect(Object.keys(exported.collections)).toEqual(COLLECTIONS);
    expect(exported.exportedAt).toEqual(expect.any(String));
    expect(exported.collections.people).toHaveLength(1);
    const text = JSON.stringify(exported);
    for (const secret of [
      googleSub,
      tokenHash,
      passwordHash,
      bytes.toString("base64"),
      bytes.toString("hex"),
    ]) {
      expect(text).not.toContain(secret);
    }
  });
});
