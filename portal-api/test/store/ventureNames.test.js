// Venture names on both stores: the memory store's check of ventures_name_key (migrations 0007
// and 0008) must refuse the same names as Postgres, by the same key (ventureNameKey in
// lib/schema.js). Part of the contract in contract.test.js, kept apart for its length.
import { describe, expect, it } from "vitest";
import { validateImport } from "../../lib/validate.js";
import { bothStores, id } from "./bothStores.js";
import { testDatabase } from "./helpers.js";

const db = testDatabase();
const onBothStores = bothStores(db);

describe("both stores", () => {
  it("refuse a second live venture with the same name key the same way", async () => {
    const { memory, postgres } = await onBothStores(async (store, step) => {
      const [cafe, other, third, fourth] = [id("v", 1), id("v", 2), id("v", 3), id("v", 4)];
      await step(() => store.create("ventures", { id: cafe, name: "Café Labs" }));
      await step(() => store.create("ventures", { id: other, name: "cafe-labs!" }));
      await step(() => store.create("ventures", { id: other, name: "Other Co" }));
      await step(() => store.update("ventures", other, { name: "CAFE LABS" }));
      await step(() => store.update("ventures", cafe, { name: "cafe labs" }));
      await step(() => store.softDelete("ventures", cafe));
      await step(() => store.update("ventures", other, { name: "Café  Labs" }));
      await step(() => store.restore("ventures", cafe));
      await step(() =>
        store.importCollections(
          validateImport({ ventures: [{ id: third, name: "CAFÉ LABS" }] }).collections,
        ),
      );
      await step(() =>
        store.importCollections(
          validateImport({
            ventures: [
              { id: third, name: "Third" },
              { id: fourth, name: "THIRD" },
            ],
          }).collections,
        ),
      );
      await step(() =>
        store.importCollections(
          validateImport({ ventures: [{ id: other, name: "cafe labs" }] }).collections,
        ),
      );
      await step(() => store.list("ventures", { includeDeleted: true }));
    });
    expect(memory).toEqual(postgres);
    const taken = { error: "conflict", details: { field: "name", reason: "already_listed" } };
    expect([postgres[1], postgres[3], postgres[7]]).toEqual([taken, taken, taken]);
    expect(postgres[4]).toMatchObject({ name: "cafe labs", version: 2 });
    expect(postgres[6]).toMatchObject({ name: "Café  Labs" });
    expect(postgres[8]).toEqual({
      error: "invalid",
      details: {
        field: "name",
        reason: "already_listed",
        collection: "ventures",
        id: id("v", 3),
      },
    });
    expect(postgres[9]).toMatchObject({ details: { id: id("v", 4), reason: "already_listed" } });
    expect(postgres[10]).toMatchObject({ ventures: { inserted: 0, updated: 1, skipped: 0 } });
    expect(
      postgres[11].map((venture) => [venture.id, venture.name, Boolean(venture.deletedAt)]),
    ).toEqual([
      [id("v", 1), "cafe labs", true],
      [id("v", 2), "cafe labs", false],
    ]);
  });
  it("fold compatibility forms into a venture's name key the same way", async () => {
    const { memory, postgres } = await onBothStores(async (store, step) => {
      await step(() => store.create("ventures", { id: id("v", 1), name: "Fran Labs" }));
      await step(() => store.create("ventures", { id: id("v", 2), name: "Pro\uFB01t Co" }));
      for (const [n, name] of [
        [3, "\uFF26\uFF52\uFF41\uFF4E Labs"],
        [4, "\u{1D405}\u{1D42B}\u{1D41A}\u{1D427} Labs"],
        [5, "Profit Co"],
        [6, "Fr\u0430n Labs"],
        [7, "Labs"],
      ]) {
        await step(() => store.create("ventures", { id: id("v", n), name }));
      }
      await step(() => store.list("ventures"));
    });
    expect(memory).toEqual(postgres);
    const taken = { error: "conflict", details: { field: "name", reason: "already_listed" } };
    expect(postgres.slice(2, 5)).toEqual([taken, taken, taken]);
    expect(postgres.at(-1).map((venture) => venture.name)).toEqual([
      "Fran Labs",
      "Pro\uFB01t Co",
      "Fr\u0430n Labs",
      "Labs",
    ]);
  });
});
