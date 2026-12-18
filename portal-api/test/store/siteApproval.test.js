// An admin's check of a venture or a person on entcornell.com, on both stores (bothStores.js):
// an admin's siteApproved sets or clears it, a member's change never touches it, imports keep it
// as the file records it, and deleting a person clears it. All names here are made up.
import { describe, expect, it } from "vitest";
import { bothStores, id } from "./bothStores.js";
import { testDatabase } from "./helpers.js";

const db = testDatabase();
const onBothStores = bothStores(db);

describe("both stores", () => {
  it("check ventures for entcornell.com, and clear a check, the same way", async () => {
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
      // A member's changes keep it: other edits, the founders sent back as the member sees
      // them, any rename, a founder added or removed, and taking the venture off.
      await step(() => store.update("ventures", labs, { tagline: "Kept" }, member));
      await step(() => store.update("ventures", labs, { founderIds: [ada] }, member));
      await step(() => store.update("ventures", labs, { name: "approval   LABS" }, member));
      await step(() => store.update("ventures", labs, { name: "Approval-Labs" }, member));
      await step(() => store.update("ventures", labs, { founderIds: [ada, bo] }, member));
      await step(() => store.update("ventures", labs, { founderIds: [bo] }, member));
      await step(() => store.update("ventures", labs, { showOnSite: false }, member));
      await step(() => store.get("ventures", labs));
      // An admin's own changes keep it too, unless they send siteApproved.
      await step(() =>
        store.update("ventures", labs, { founderIds: [ada], siteApproved: true }, admin),
      );
      await step(() =>
        store.update("ventures", labs, { founderIds: [bo], name: "Admin Renamed" }, admin),
      );
      await step(() => store.update("ventures", labs, { siteApproved: false }, admin));
      await step(() => store.update("ventures", labs, { siteApproved: "yes" }, admin));
      // A member's claim of a checked venture with no founders keeps it.
      await step(() =>
        store.create("ventures", { id: orphan, name: "Orphan Co", siteApproved: true }, admin),
      );
      await step(() => store.update("ventures", orphan, { founderIds: [bo] }, member));
      // Imports keep a check as the file records it, or check now by whoever imports.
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
    // Each venture step's check: who checked, or null once cleared.
    const checkedBy = memory
      .slice(3, 18)
      .map((step) => (step.error ? step.error : step.siteApprovedBy));
    expect(checkedBy).toEqual([
      ...Array(11).fill("Ada Admin"),
      null,
      "invalid",
      "Ada Admin",
      "Ada Admin",
    ]);
    expect(memory[17]).toMatchObject({ founderIds: [bo], siteApprovedBy: "Ada Admin" });
    expect(postgres.at(-2).map((venture) => [venture.name, venture.siteApprovedBy])).toEqual([
      ["Admin Renamed", null],
      ["Orphan Co", null],
      ["Filed Co", "db:seed"],
      ["Fresh Co", "Importer"],
    ]);
  });

  it("keep it through a member's change to the logo or the other founders, and keep an imported check current", async () => {
    const { memory, postgres } = await onBothStores(async (store, step) => {
      const ada = id("p", 1);
      const [labs, filed, changed] = [1, 2, 3].map((n) => id("v", n));
      const [mine, face] = ["M", "F"].map((letter) => letter.repeat(22));
      const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0, 0, 0, 1]);
      const account = await store.accounts.create({
        googleSub: "100000000000000000099",
        email: "bo@example.com",
        emailVerified: true,
        name: "Bo Example",
      });
      await step(() =>
        store.photos.put({
          id: mine,
          contentType: "image/png",
          bytes: png,
          createdByAccountId: account.id,
        }),
      );
      await step(() => store.photos.put({ id: face, contentType: "image/png", bytes: png }));
      await step(() =>
        store.create("people", {
          id: ada,
          name: "Ada Example",
          status: "active",
          photo: `upload:${face}`,
        }),
      );
      const admin = { actor: "Ada Admin" };
      const member = { actor: "Bo Example" };
      const created = await step(() =>
        store.create(
          "ventures",
          {
            id: labs,
            name: "Logo Labs",
            otherFounders: "A Friend",
            showOnSite: true,
            siteApproved: true,
          },
          admin,
        ),
      );
      // The check keeps its time: a member's change never stamps or clears it.
      const kept = async () =>
        (await store.get("ventures", labs)).siteApprovedAt === created.siteApprovedAt;
      await step(() => store.update("ventures", labs, { otherFounders: "a  FRIEND" }, member));
      await step(kept);
      await step(() => store.update("ventures", labs, { otherFounders: "Someone Else" }, member));
      await step(kept);
      await step(() => store.update("ventures", labs, { logo: `upload:${mine}` }, member));
      await step(kept);
      // The photo rules: only one's own upload with `uploaded`; never a person's with
      // notPersonPhoto.
      const loads = async (photo, viewer) => Boolean(await store.photos.get(photo, viewer));
      const uploader = { personId: null, accountId: account.id };
      await step(() => loads(mine, { ...uploader, uploaded: true }));
      await step(() => loads(face, { personId: ada, accountId: null }));
      await step(() => loads(face, { personId: ada, accountId: null, uploaded: true }));
      await step(() => loads(face, { personId: null, accountId: null, notPersonPhoto: true }));
      await step(() => loads(mine, { personId: null, accountId: null, notPersonPhoto: true }));
      // With `unlinked`, only an upload no live record links, the uploader's own included.
      const spare = "S".repeat(22);
      await step(() =>
        store.photos.put({
          id: spare,
          contentType: "image/png",
          bytes: png,
          createdByAccountId: account.id,
        }),
      );
      await step(() => loads(mine, { ...uploader, uploaded: true, unlinked: true }));
      await step(() => loads(spare, { ...uploader, uploaded: true, unlinked: true }));
      // An import keeps a check current unless the file shows a change after it.
      const record = (venture, name, updatedAt) => ({
        id: venture,
        name,
        showOnSite: true,
        siteApprovedAt: "2026-12-01T00:00:00.000Z",
        siteApprovedBy: "db:seed",
        ...(updatedAt ? { updatedAt } : {}),
      });
      await step(() =>
        store.importCollections(
          {
            ventures: [
              record(filed, "Filed Co"),
              record(changed, "Changed Co", "2026-12-02T00:00:00.000Z"),
            ],
          },
          { actor: "Importer" },
        ),
      );
      for (const venture of [filed, changed]) {
        await step(async () => {
          const { siteApprovedAt, updatedAt } = await store.get("ventures", venture);
          return siteApprovedAt >= updatedAt;
        });
      }
    });
    expect(memory).toEqual(postgres);
    expect(memory.slice(4, 10)).toEqual([
      expect.objectContaining({ otherFounders: "a  FRIEND", siteApprovedBy: "Ada Admin" }),
      true,
      expect.objectContaining({ otherFounders: "Someone Else", siteApprovedBy: "Ada Admin" }),
      true,
      expect.objectContaining({
        logo: "upload:MMMMMMMMMMMMMMMMMMMMMM",
        siteApprovedBy: "Ada Admin",
      }),
      true,
    ]);
    expect(memory.slice(10, 15)).toEqual([true, true, false, false, true]);
    expect(memory.slice(16, 18)).toEqual([false, true]);
    expect(memory.slice(-2)).toEqual([true, false]);
  });

  it("check people for the Brothers page, and keep the check through a member's change to the card", async () => {
    const { memory, postgres } = await onBothStores(async (store, step) => {
      const [ada, bo] = [1, 2].map((n) => id("p", n));
      const admin = { actor: "Ada Admin" };
      const member = { actor: "Bo Example", actorPersonId: bo };
      await step(() => store.create("people", { id: ada, name: "Ada Example", status: "active" }));
      const created = await step(() =>
        store.create(
          "people",
          {
            id: bo,
            name: "Bo Example",
            status: "active",
            email: "bo@example.com",
            showOnSite: true,
            siteApproved: true,
            siteRole: "President",
            siteRoleOrder: 1,
          },
          admin,
        ),
      );
      // The check keeps its time: a member's change never stamps or clears it.
      const kept = async () =>
        (await store.get("people", bo)).siteApprovedAt === created.siteApprovedAt;
      // A member's changes keep it: other text, a new name, a new photo, the email turned on
      // or changed while on, and turning the card off.
      await step(() => store.update("people", bo, { hobbies: "Chess", photoFocus: 40 }, member));
      await step(() => store.update("people", bo, { name: "bo   EXAMPLE" }, member));
      await step(() => store.update("people", bo, { name: "Bo Changed" }, member));
      await step(() => store.update("people", bo, { photo: "/headshots/bo.webp" }, member));
      await step(() => store.update("people", bo, { showEmailOnSite: true }, member));
      await step(() => store.update("people", bo, { email: "bo2@example.com" }, member));
      await step(() => store.update("people", bo, { showEmailOnSite: false }, member));
      await step(() => store.update("people", bo, { showOnSite: false }, member));
      await step(kept);
      // An admin's own changes keep it.
      await step(() => store.update("people", bo, { name: "Admin Renamed" }, admin));
      await step(kept);
      // An export carries the check, and an import keeps it.
      await step(() =>
        store.importCollections(
          {
            people: [
              {
                id: ada,
                siteApprovedAt: "2026-12-01T00:00:00.000Z",
                siteApprovedBy: "brothers page",
              },
            ],
          },
          { actor: "Importer" },
        ),
      );
      await step(async () => (await store.get("people", ada)).siteApprovedBy);
      // A change of status keeps it, a move from alumni back to a listed one included.
      await step(() => store.update("people", bo, { status: "alumni" }, admin));
      await step(kept);
      await step(() => store.update("people", bo, { status: "active" }, member));
      await step(kept);
      await step(() => store.update("people", bo, { status: "away" }, member));
      await step(kept);
      // Deleting clears it, so a restored card comes back to the Admin page as new.
      await step(() => store.softDelete("people", bo, admin));
      await step(() => store.restore("people", bo, admin));
      await step(async () => (await store.get("people", bo)).siteApprovedAt);
      await step(() => store.exportAll());
    });
    expect(memory).toEqual(postgres);
    expect(memory[1]).toMatchObject({
      siteApprovedBy: "Ada Admin",
      siteRole: "President",
      siteRoleOrder: 1,
      showOnSite: true,
    });
    expect(memory.slice(2, 10).map((person) => person.siteApprovedBy)).toEqual(
      Array(8).fill("Ada Admin"),
    );
    expect([10, 12, 16, 18, 20].map((index) => memory[index])).toEqual(Array(5).fill(true));
    expect(memory[14]).toBe("brothers page");
    expect(memory[23]).toBeNull();
  });
});
