import { describe, expect, it } from "vitest";
import { minimal, newId, testDatabase } from "./helpers.js";

const db = testDatabase();

// Creates people from [name, bigName] pairs, bigs first, and returns { name: id }.
async function family(pairs) {
  const ids = {};
  for (const [name, big] of pairs) {
    const person = minimal("people", { name, bigId: big ? ids[big] : null });
    ids[name] = (await db.store.create("people", person)).id;
  }
  return ids;
}

const cycle = { code: "lineage_cycle", details: { field: "bigId" } };

describe("lineage loops", () => {
  it("refuses a person as their own big", async () => {
    const { store } = db;
    const id = newId("people");
    await expect(
      store.create("people", minimal("people", { id, bigId: id })),
    ).rejects.toMatchObject(cycle);
    const person = await store.create("people", minimal("people"));
    await expect(store.update("people", person.id, { bigId: person.id })).rejects.toMatchObject(
      cycle,
    );
  });

  it("refuses a big who is your own little", async () => {
    const ids = await family([
      ["Big", null],
      ["Little", "Big"],
    ]);
    await expect(db.store.update("people", ids.Big, { bigId: ids.Little })).rejects.toMatchObject(
      cycle,
    );
    expect((await db.store.get("people", ids.Big)).bigId).toBeNull();
  });

  it("refuses a loop through many generations", async () => {
    const ids = await family([
      ["A", null],
      ["B", "A"],
      ["C", "B"],
      ["D", "C"],
      ["E", "D"],
    ]);
    await expect(db.store.update("people", ids.A, { bigId: ids.E })).rejects.toMatchObject(cycle);
    await expect(db.store.update("people", ids.B, { bigId: ids.D })).rejects.toMatchObject(cycle);
  });

  it("refuses a loop through a deleted person", async () => {
    const ids = await family([
      ["A", null],
      ["B", "A"],
      ["C", "B"],
    ]);
    await db.store.softDelete("people", ids.B);
    await expect(db.store.update("people", ids.A, { bigId: ids.C })).rejects.toMatchObject(cycle);
  });

  it("allows moving a person to another branch", async () => {
    const ids = await family([
      ["Root", null],
      ["Left", "Root"],
      ["Right", "Root"],
      ["Leaf", "Left"],
    ]);
    const moved = await db.store.update("people", ids.Leaf, { bigId: ids.Right });
    expect(moved.bigId).toBe(ids.Right);
    const rehomed = await db.store.update("people", ids.Left, { bigId: ids.Leaf });
    expect(rehomed.bigId).toBe(ids.Leaf);
  });
});

describe("lineage()", () => {
  it("gives every live person a depth and the root of their tree", async () => {
    const ids = await family([
      ["Root", null],
      ["Child", "Root"],
      ["Grandchild", "Child"],
      ["Sibling", "Root"],
      ["Loner", null],
    ]);
    const nodes = await db.store.lineage();
    const byId = Object.fromEntries(nodes.map((node) => [node.id, node]));
    expect(nodes).toHaveLength(5);
    expect(byId[ids.Root]).toEqual({ id: ids.Root, bigId: null, depth: 0, rootId: ids.Root });
    expect(byId[ids.Child]).toEqual({ id: ids.Child, bigId: ids.Root, depth: 1, rootId: ids.Root });
    expect(byId[ids.Grandchild]).toEqual({
      id: ids.Grandchild,
      bigId: ids.Child,
      depth: 2,
      rootId: ids.Root,
    });
    expect(byId[ids.Sibling]).toMatchObject({ depth: 1, rootId: ids.Root });
    expect(byId[ids.Loner]).toEqual({ id: ids.Loner, bigId: null, depth: 0, rootId: ids.Loner });
    expect(nodes.map((node) => node.depth)).toEqual([0, 0, 1, 1, 2]);
  });

  it("leaves deleted people out and starts a new tree below them", async () => {
    const ids = await family([
      ["Root", null],
      ["Middle", "Root"],
      ["Bottom", "Middle"],
      ["Under", "Bottom"],
    ]);
    await db.store.softDelete("people", ids.Middle);
    const byId = Object.fromEntries((await db.store.lineage()).map((node) => [node.id, node]));
    expect(byId[ids.Middle]).toBeUndefined();
    expect(byId[ids.Bottom]).toEqual({ id: ids.Bottom, bigId: null, depth: 0, rootId: ids.Bottom });
    expect(byId[ids.Under]).toMatchObject({ bigId: ids.Bottom, depth: 1, rootId: ids.Bottom });
    expect(byId[ids.Root]).toMatchObject({ depth: 0 });
  });

  it("is empty without people", async () => {
    expect(await db.store.lineage()).toEqual([]);
  });
});

describe("people.findForSignIn", () => {
  it("matches email or netid ignoring case, and says which", async () => {
    const { store } = db;
    const ada = await store.create(
      "people",
      minimal("people", { email: "Ada.Example@Example.com", netid: "AE123" }),
    );
    const byEmail = await store.people.findForSignIn({ email: "ada.example@EXAMPLE.com" });
    expect(byEmail).toEqual({ person: ada, matchedOn: "email" });
    const byNetid = await store.people.findForSignIn({
      email: "ae123@example.edu",
      netid: "ae123",
    });
    expect(byNetid).toEqual({ person: ada, matchedOn: "netid" });
  });

  it("prefers the email match over a netid match on someone else", async () => {
    const { store } = db;
    const byMail = await store.create("people", minimal("people", { email: "jd1@example.edu" }));
    await store.create("people", minimal("people", { netid: "jd1" }));
    const found = await store.people.findForSignIn({ email: "jd1@example.edu", netid: "jd1" });
    expect(found).toMatchObject({ person: { id: byMail.id }, matchedOn: "email" });
  });

  it("skips deleted people, finds hidden ones, and answers null otherwise", async () => {
    const { store } = db;
    const gone = await store.create("people", minimal("people", { email: "gone@example.com" }));
    await store.softDelete("people", gone.id);
    expect(await store.people.findForSignIn({ email: "gone@example.com" })).toBeNull();

    const hidden = await store.create("people", minimal("people", { netid: "hp42", hidden: true }));
    expect(await store.people.findForSignIn({ netid: "HP42" })).toMatchObject({
      person: { id: hidden.id },
      matchedOn: "netid",
    });
    expect(await store.people.findForSignIn({ email: "nobody@example.com" })).toBeNull();
    expect(await store.people.findForSignIn({ email: "", netid: null })).toBeNull();
    expect(await store.people.findForSignIn({})).toBeNull();
  });
});

describe("people.setReviewed", () => {
  it("stamps reviewedAt and clears enrichedFields", async () => {
    const { store } = db;
    const person = minimal("people", { linkedin: "https://example.com/in/ada" });
    await store.create("people", { ...person, enrichedFields: ["linkedin"] });
    const reviewed = await store.people.setReviewed(person.id, {
      actor: "Ada Example",
      actorPersonId: person.id,
    });
    expect(reviewed).toMatchObject({
      enrichedFields: [],
      updatedBy: "Ada Example",
      updatedByPersonId: person.id,
      version: 2,
    });
    expect(reviewed.reviewedAt).toEqual(expect.any(String));
    expect(reviewed.linkedin).toBe("https://example.com/in/ada");
  });

  it("answers not_found for a missing or deleted person", async () => {
    const { store } = db;
    const person = await store.create("people", minimal("people"));
    await store.softDelete("people", person.id);
    for (const id of [person.id, newId("people")]) {
      await expect(store.people.setReviewed(id)).rejects.toMatchObject({ code: "not_found" });
    }
  });
});

describe("people.visibility", () => {
  it("lists every live person's id and hidden flag, oldest first", async () => {
    const { store } = db;
    const [shown, hidden, gone] = [
      minimal("people", { name: "Shown Example" }),
      minimal("people", { name: "Hidden Example", hidden: true }),
      minimal("people", { name: "Gone Example" }),
    ];
    for (const person of [shown, hidden, gone]) await store.create("people", person);
    await store.softDelete("people", gone.id);
    expect(await store.people.visibility()).toEqual([
      { id: shown.id, hidden: false },
      { id: hidden.id, hidden: true },
    ]);
  });
});
