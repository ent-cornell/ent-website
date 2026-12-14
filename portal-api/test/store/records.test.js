import { describe, expect, it } from "vitest";
import { COLLECTIONS } from "../../lib/schema.js";
import { StoreError } from "../../lib/store/index.js";
import { complete, fieldsOf, minimal, newId, testDatabase } from "./helpers.js";

const db = testDatabase();

// Two people, two contacts and a venture for refs to point at, listed out of creation
// order so the tests can tell stored order from insertion order.
async function seedLinks() {
  const { store } = db;
  const [a, b] = [minimal("people", { name: "Lin One" }), minimal("people", { name: "Lin Two" })];
  const [c, d] = [minimal("contacts"), minimal("contacts", { name: "Second Contact" })];
  const venture = minimal("ventures");
  for (const person of [a, b]) await store.create("people", person, { actor: "Seeder" });
  for (const contact of [c, d]) await store.create("contacts", contact, { actor: "Seeder" });
  await store.create("ventures", venture, { actor: "Seeder" });
  return { people: [b.id, a.id], contacts: [d.id, c.id], ventures: [venture.id] };
}

// A change to one field of each type the collection has, refs reversed.
function patchFor(collection, links) {
  const patches = {
    people: { headline: "Changed", industries: ["Climate"], gradYear: 2029, hidden: false },
    ventures: { stage: "funded", founderIds: [...links.people].reverse(), hiring: false },
    contacts: { warmth: "strong", ownerIds: [links.people[1]], tags: [] },
    interactions: { summary: "Changed", contactIds: [...links.contacts].reverse(), personIds: [] },
    competitions: { judgeIds: [links.contacts[1]], placements: [], links: [] },
    resources: { pinned: false, description: null },
    classes: { order: 14, notes: "" },
  };
  return patches[collection];
}

describe("records", () => {
  it.each(COLLECTIONS)("round-trips every field of %s and updates it", async (collection) => {
    const { store } = db;
    const links = await seedLinks();
    const record = complete(collection, links);

    const created = await store.create(collection, record, { actor: "Ada" });
    expect(fieldsOf(created)).toEqual(fieldsOf(record));
    expect(created).toMatchObject({
      id: record.id,
      createdBy: "Ada",
      updatedBy: "Ada",
      deletedAt: null,
      version: 1,
    });
    expect(new Date(created.createdAt).toISOString()).toBe(created.createdAt);
    expect(await store.get(collection, record.id)).toEqual(created);
    expect(await store.list(collection)).toContainEqual(created);

    const patch = patchFor(collection, links);
    const updated = await store.update(collection, record.id, patch, { actor: "Grace" });
    const expected = { ...fieldsOf(created), ...patch };
    for (const [key, value] of Object.entries(patch)) {
      if (value === null || value === "") expected[key] = null;
    }
    expect(fieldsOf(updated)).toEqual(expected);
    expect(updated).toMatchObject({ createdBy: "Ada", updatedBy: "Grace", version: 2 });
    expect(updated.createdAt).toBe(created.createdAt);
  });

  it("keeps refs in the order given and replaces them on update", async () => {
    const { store } = db;
    const people = [];
    for (const name of ["First", "Second", "Third"]) {
      people.push(await store.create("people", minimal("people", { name })));
    }
    const [first, second, third] = people.map((person) => person.id);
    const venture = minimal("ventures", { founderIds: [third, first, second] });
    expect((await store.create("ventures", venture)).founderIds).toEqual([third, first, second]);

    const reordered = await store.update("ventures", venture.id, { founderIds: [second, third] });
    expect(reordered.founderIds).toEqual([second, third]);
    expect((await store.get("ventures", venture.id)).founderIds).toEqual([second, third]);

    const cleared = await store.update("ventures", venture.id, { founderIds: [] });
    expect(cleared.founderIds).toEqual([]);
    expect(cleared.version).toBe(3);
  });

  it("drops a repeated ref id instead of failing", async () => {
    const { store } = db;
    const person = await store.create("people", minimal("people"));
    const venture = minimal("ventures", { founderIds: [person.id, person.id] });
    expect((await store.create("ventures", venture)).founderIds).toEqual([person.id]);
  });

  it("stores empty strings as null and fills missing lists and flags", async () => {
    const { store } = db;
    const person = await store.create("people", minimal("people", { headline: "", bio: null }));
    expect(person).toMatchObject({
      headline: null,
      bio: null,
      industries: [],
      experience: [],
      openTo: [],
      sources: [],
      hidden: false,
      bigId: null,
      claimed: false,
      reviewedAt: null,
      enrichedFields: [],
    });
  });

  it("lists live records oldest first", async () => {
    const { store } = db;
    const first = await store.create("resources", minimal("resources", { title: "One" }));
    const second = await store.create("resources", minimal("resources", { title: "Two" }));
    const ids = (await store.list("resources")).map((record) => record.id);
    expect(ids).toEqual([first.id, second.id]);
  });

  it("soft deletes, lists deleted records and restores them", async () => {
    const { store } = db;
    const person = await store.create("people", minimal("people"), { actor: "Ada" });

    const deleted = await store.softDelete("people", person.id, { actor: "Admin" });
    expect(deleted).toMatchObject({ updatedBy: "Admin", version: 2 });
    expect(deleted.deletedAt).toEqual(expect.any(String));
    expect(await store.get("people", person.id)).toBeNull();
    expect(await store.get("people", person.id, { includeDeleted: true })).toEqual(deleted);
    expect(await store.list("people")).toEqual([]);
    expect(await store.list("people", { includeDeleted: true })).toEqual([deleted]);

    const trash = await store.listDeleted();
    expect(Object.keys(trash).sort()).toEqual([...COLLECTIONS].sort());
    expect(trash.people).toEqual([deleted]);
    expect(trash.ventures).toEqual([]);

    await expect(store.update("people", person.id, { headline: "x" })).rejects.toMatchObject({
      code: "not_found",
    });
    await expect(store.softDelete("people", person.id)).rejects.toMatchObject({
      code: "not_found",
    });

    const restored = await store.restore("people", person.id, { actor: "Admin" });
    expect(restored).toMatchObject({ deletedAt: null, version: 3 });
    expect(await store.restore("people", person.id)).toEqual(restored);
    expect(await store.listDeleted()).toMatchObject({ people: [] });
  });

  it("answers not_found for records that do not exist", async () => {
    const { store } = db;
    const id = newId("people");
    expect(await store.get("people", id)).toBeNull();
    // One at a time: a refusal nobody awaits yet would count as an unhandled rejection.
    for (const attempt of [
      () => store.update("people", id, { headline: "x" }),
      () => store.softDelete("people", id),
      () => store.restore("people", id),
    ]) {
      await expect(attempt()).rejects.toMatchObject({ code: "not_found", details: { id } });
    }
  });

  it("refuses an update based on an old version", async () => {
    const { store } = db;
    const person = await store.create("people", minimal("people"));
    const first = await store.update(
      "people",
      person.id,
      { headline: "A" },
      { expectedVersion: 1 },
    );
    expect(first.version).toBe(2);

    const stale = store.update("people", person.id, { headline: "B" }, { expectedVersion: 1 });
    await expect(stale).rejects.toBeInstanceOf(StoreError);
    await expect(
      store.update("people", person.id, { headline: "B" }, { expectedVersion: 1 }),
    ).rejects.toMatchObject({ code: "version_conflict", details: { currentVersion: 2 } });
    expect((await store.get("people", person.id)).headline).toBe("A");

    const current = await store.update(
      "people",
      person.id,
      { headline: "C" },
      { expectedVersion: "2" },
    );
    expect(current.version).toBe(3);
  });

  it("keeps each email and netid on one live person, ignoring case", async () => {
    const { store } = db;
    const ada = minimal("people", { email: "Ada@Example.com", netid: "AE123" });
    await store.create("people", ada);

    await expect(
      store.create("people", minimal("people", { email: "ada@example.COM" })),
    ).rejects.toMatchObject({ code: "conflict", details: { field: "email" } });
    await expect(
      store.create("people", minimal("people", { netid: "ae123" })),
    ).rejects.toMatchObject({ code: "conflict", details: { field: "netid" } });

    const other = await store.create("people", minimal("people", { email: "other@example.com" }));
    await expect(
      store.update("people", other.id, { email: "ADA@example.com" }),
    ).rejects.toMatchObject({ code: "conflict", details: { field: "email" } });

    // A deleted person releases both; restoring them would take them back, so it is refused.
    await store.softDelete("people", ada.id);
    await store.create("people", minimal("people", { email: "ada@example.com", netid: "ae123" }));
    await expect(store.restore("people", ada.id)).rejects.toMatchObject({
      code: "conflict",
      details: { field: "email" },
    });
  });

  it("keeps pledge class names unique among live classes, ignoring case", async () => {
    const { store } = db;
    const xi = await store.create("classes", minimal("classes", { name: "Xi" }));
    await expect(store.create("classes", minimal("classes", { name: "xi" }))).rejects.toMatchObject(
      { code: "conflict", details: { field: "name" } },
    );
    await store.softDelete("classes", xi.id);
    await expect(store.create("classes", minimal("classes", { name: "XI" }))).resolves.toBeTruthy();
  });

  it("refuses a duplicate id", async () => {
    const { store } = db;
    const person = minimal("people");
    await store.create("people", person);
    await expect(store.create("people", person)).rejects.toMatchObject({
      code: "conflict",
      details: { field: "id" },
    });
  });

  it("refuses links to missing or deleted records", async () => {
    const { store } = db;
    const gone = await store.create("people", minimal("people"));
    await store.softDelete("people", gone.id);
    const missing = newId("people");

    const cases = [
      ["ventures", { founderIds: [missing] }, "founderIds", [missing]],
      ["ventures", { founderIds: [gone.id] }, "founderIds", [gone.id]],
      ["contacts", { ownerIds: [gone.id] }, "ownerIds", [gone.id]],
      ["people", { bigId: gone.id }, "bigId", [gone.id]],
      ["interactions", { contactIds: [newId("contacts")] }, "contactIds", undefined],
      ["competitions", { judgeIds: [newId("contacts")] }, "judgeIds", undefined],
    ];
    for (const [collection, fields, field, ids] of cases) {
      const attempt = store.create(collection, minimal(collection, fields));
      await expect(attempt).rejects.toMatchObject({
        code: "invalid_ref",
        details: ids ? { field, ids } : { field },
      });
    }

    const venture = newId("ventures");
    const placements = [{ place: "1st", ventureId: venture, personIds: [missing] }];
    await expect(
      store.create("competitions", minimal("competitions", { placements })),
    ).rejects.toMatchObject({ code: "invalid_ref", details: { field: "placements" } });

    const live = await store.create("people", minimal("people"));
    await expect(store.update("people", live.id, { bigId: missing })).rejects.toMatchObject({
      code: "invalid_ref",
      details: { field: "bigId", ids: [missing] },
    });
    expect(await store.list("ventures")).toEqual([]);
  });

  it("refuses unknown fields, wrong types and empty required fields", async () => {
    const { store } = db;
    const invalid = (details) => ({ code: "invalid", details });
    const cases = [
      [{ foo: 1 }, { fields: ["foo"], reason: "unknown_fields" }],
      [{ claimed: true }, { fields: ["claimed"] }],
      [{ name: "" }, { fields: ["name"], reason: "required" }],
      [{ gradYear: "2027" }, { field: "gradYear", reason: "type" }],
      [{ industries: "Fintech" }, { field: "industries" }],
      [{ hidden: "yes" }, { field: "hidden" }],
      [{ experience: ["Intern"] }, { field: "experience" }],
      [{ enrichedFields: ["notAField"] }, { field: "enrichedFields" }],
    ];
    for (const [fields, details] of cases) {
      await expect(store.create("people", minimal("people", fields))).rejects.toMatchObject(
        invalid(details),
      );
    }
    const { name, ...nameless } = minimal("people");
    expect(name).toBeTruthy();
    await expect(store.create("people", nameless)).rejects.toMatchObject(
      invalid({ fields: ["name"] }),
    );
    await expect(
      store.create("people", minimal("people", { id: "p_short" })),
    ).rejects.toMatchObject(invalid({ field: "id" }));
    await expect(store.create("ventures", minimal("people"))).rejects.toMatchObject(
      invalid({ field: "id" }),
    );
    await expect(store.list("members")).rejects.toMatchObject(invalid({ collection: "members" }));

    const person = await store.create("people", minimal("people"));
    await expect(store.update("people", person.id, {})).rejects.toMatchObject(
      invalid({ reason: "empty" }),
    );
    await expect(store.update("people", person.id, { status: null })).rejects.toMatchObject(
      invalid({ fields: ["status"] }),
    );
    await expect(store.update("people", person.id, { version: 9 })).rejects.toMatchObject(
      invalid({ fields: ["version"] }),
    );
  });

  it("stores enrichedFields on people and nowhere else", async () => {
    const { store } = db;
    const person = minimal("people", { linkedin: "https://example.com/in/ada" });
    const created = await store.create("people", { ...person, enrichedFields: ["linkedin"] });
    expect(created.enrichedFields).toEqual(["linkedin"]);
    const updated = await store.update("people", person.id, { enrichedFields: [] });
    expect(updated.enrichedFields).toEqual([]);
    await expect(
      store.create("ventures", minimal("ventures", { enrichedFields: [] })),
    ).rejects.toMatchObject({ code: "invalid", details: { fields: ["enrichedFields"] } });
  });
});
