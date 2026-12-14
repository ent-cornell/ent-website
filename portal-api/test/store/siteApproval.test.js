// A venture's approval for entcornell.com on both stores (bothStores.js): an admin's
// siteApproved approves or withdraws it, a member's change to its founders or its name (in any
// way but case and spacing) takes it away, their other changes keep it, and imports keep it as the file records it. All
// names here are made up.
import { describe, expect, it } from "vitest";
import { bothStores, id } from "./bothStores.js";
import { testDatabase } from "./helpers.js";

const db = testDatabase();
const onBothStores = bothStores(db);

describe("both stores", () => {
  it("approve ventures for entcornell.com, and take approvals away, the same way", async () => {
    const { memory, postgres } = await onBothStores(async (store, step) => {
      const [ada, bo, hal] = [1, 2, 3].map((n) => id("p", n));
      const [labs, orphan, filed, fresh] = [1, 2, 3, 4].map((n) => id("v", n));
      for (const [person, name, hidden] of [
        [ada, "Ada Example", false],
        [bo, "Bo Example", false],
        [hal, "Hal Hidden", true],
      ]) {
        await step(() => store.create("people", { id: person, name, status: "active", hidden }));
      }
      const admin = { actor: "Ada Admin" };
      // A member who sees Ada and Bo but not Hal, as the API passes them.
      const member = {
        actor: "Bo Example",
        actorPersonId: bo,
        seesPerson: (person) => person !== hal,
        resetsSiteApproval: true,
      };
      await step(() =>
        store.create(
          "ventures",
          {
            id: labs,
            name: "Approval Labs",
            founderIds: [ada, hal],
            showOnSite: true,
            siteApproved: true,
          },
          admin,
        ),
      );
      // Other edits, the founders sent back as the member sees them and a rename of case and
      // spacing keep it.
      await step(() => store.update("ventures", labs, { tagline: "Kept" }, member));
      await step(() => store.update("ventures", labs, { founderIds: [ada] }, member));
      await step(() => store.update("ventures", labs, { name: "approval   LABS" }, member));
      await step(() => store.update("ventures", labs, { showOnSite: false }, member));
      await step(() => store.get("ventures", labs));
      // Any other rename takes it away, punctuation alone included (same ventureNameKey).
      await step(() => store.update("ventures", labs, { name: "Approval-Labs" }, member));
      await step(() => store.update("ventures", labs, { siteApproved: true }, admin));
      // So does adding a founder, or removing one.
      await step(() => store.update("ventures", labs, { founderIds: [ada, bo] }, member));
      await step(() => store.update("ventures", labs, { siteApproved: true }, admin));
      await step(() => store.update("ventures", labs, { founderIds: [bo] }, member));
      // An admin's own changes keep it, unless they send siteApproved.
      await step(() =>
        store.update("ventures", labs, { founderIds: [ada], siteApproved: true }, admin),
      );
      await step(() =>
        store.update("ventures", labs, { founderIds: [bo], name: "Admin Renamed" }, admin),
      );
      await step(() => store.update("ventures", labs, { siteApproved: false }, admin));
      await step(() => store.update("ventures", labs, { siteApproved: "yes" }, admin));
      // A claim of an approved venture with no founders takes it away too.
      await step(() =>
        store.create("ventures", { id: orphan, name: "Orphan Co", siteApproved: true }, admin),
      );
      await step(() => store.update("ventures", orphan, { founderIds: [bo] }, member));
      // Imports keep an approval as the file records it, or approve now by whoever imports.
      await step(() =>
        store.importCollections(
          {
            ventures: [
              {
                id: filed,
                name: "Filed Co",
                showOnSite: true,
                siteApprovedAt: "2026-12-01T00:00:00.000Z",
                siteApprovedBy: "db:seed",
              },
              { id: fresh, name: "Fresh Co", siteApproved: true },
              { id: orphan, siteApprovedAt: "2026-12-02T00:00:00.000Z", siteApprovedBy: null },
              { id: labs, siteApprovedAt: null, siteApprovedBy: "Ignored" },
            ],
          },
          { actor: "Importer" },
        ),
      );
      await step(() =>
        store.importCollections({ ventures: [{ id: filed, siteApprovedAt: "not a time" }] }),
      );
      await step(() => store.list("ventures"));
      await step(() => store.exportAll());
    });
    expect(memory).toEqual(postgres);
    const bo = id("p", 2);
    // Each venture step's approval: who approved, or null once taken away.
    const approvedBy = memory
      .slice(3, 20)
      .map((step) => (step.error ? step.error : step.siteApprovedBy));
    expect(approvedBy).toEqual([
      ...Array(6).fill("Ada Admin"),
      null,
      "Ada Admin",
      null,
      "Ada Admin",
      null,
      "Ada Admin",
      "Ada Admin",
      null,
      "invalid",
      "Ada Admin",
      null,
    ]);
    expect(memory[19]).toMatchObject({ founderIds: [bo], siteApprovedAt: null });
    expect(postgres.at(-2).map((venture) => [venture.name, venture.siteApprovedBy])).toEqual([
      ["Admin Renamed", null],
      ["Orphan Co", null],
      ["Filed Co", "db:seed"],
      ["Fresh Co", "Importer"],
    ]);
  });
});
