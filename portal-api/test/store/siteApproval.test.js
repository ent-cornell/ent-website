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

  it("take it away on a member's change to the logo or the other founders, and keep an imported approval current", async () => {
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
      const member = { actor: "Bo Example", resetsSiteApproval: true };
      await step(() =>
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
      const approved = async () => Boolean((await store.get("ventures", labs)).siteApprovedAt);
      await step(() => store.update("ventures", labs, { otherFounders: "a  FRIEND" }, member));
      await step(approved);
      await step(() => store.update("ventures", labs, { otherFounders: "Someone Else" }, member));
      await step(approved);
      await step(() => store.update("ventures", labs, { siteApproved: true }, admin));
      await step(() => store.update("ventures", labs, { logo: `upload:${mine}` }, member));
      await step(approved);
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
      // An import keeps an approval current unless the file shows a change after it.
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
      expect.objectContaining({ otherFounders: "a  FRIEND" }),
      true,
      expect.objectContaining({ otherFounders: "Someone Else" }),
      false,
      expect.objectContaining({ siteApprovedBy: "Ada Admin" }),
      expect.objectContaining({ logo: "upload:MMMMMMMMMMMMMMMMMMMMMM" }),
    ]);
    expect(memory.slice(10, 16)).toEqual([false, true, true, false, false, true]);
    expect(memory.slice(17, 19)).toEqual([false, true]);
    expect(memory.slice(-2)).toEqual([true, false]);
  });

  it("approve people for the Brothers page, and take a member's approval away on a change to the card", async () => {
    const { memory, postgres } = await onBothStores(async (store, step) => {
      const [ada, bo] = [1, 2].map((n) => id("p", n));
      const admin = { actor: "Ada Admin" };
      const member = { actor: "Bo Example", actorPersonId: bo, resetsSiteApproval: true };
      const approved = async () => Boolean((await store.get("people", bo)).siteApprovedAt);
      const approve = () => store.update("people", bo, { siteApproved: true }, admin);
      await step(() => store.create("people", { id: ada, name: "Ada Example", status: "active" }));
      await step(() =>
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
      // Other changes, and a rename of case and spacing, keep it. So does turning it off.
      await step(() => store.update("people", bo, { hobbies: "Chess", photoFocus: 40 }, member));
      await step(() => store.update("people", bo, { name: "bo   EXAMPLE" }, member));
      await step(() => store.update("people", bo, { showOnSite: false }, member));
      await step(approved);
      // A new name, a new photo or turning the email on each take it away.
      await step(() => store.update("people", bo, { name: "Bo Changed" }, member));
      await step(approved);
      await step(approve);
      await step(() => store.update("people", bo, { photo: "/headshots/bo.webp" }, member));
      await step(approved);
      await step(approve);
      await step(() => store.update("people", bo, { showEmailOnSite: true }, member));
      await step(approved);
      await step(approve);
      // With the email on, a new email does too; turning it off does not.
      await step(() => store.update("people", bo, { email: "bo2@example.com" }, member));
      await step(approved);
      await step(approve);
      await step(() => store.update("people", bo, { showEmailOnSite: false }, member));
      await step(approved);
      // An admin's own changes keep it.
      await step(() => store.update("people", bo, { name: "Admin Renamed" }, admin));
      await step(approved);
      // An export carries the approval, and an import keeps it.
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
      // A member moving from alumni back to a listed status takes it away; between listed
      // statuses keeps it.
      await step(() => store.update("people", bo, { status: "alumni" }, admin));
      await step(approved);
      await step(() => store.update("people", bo, { status: "active" }, member));
      await step(approved);
      await step(approve);
      await step(() => store.update("people", bo, { status: "away" }, member));
      await step(approved);
      // Deleting takes it away, so a restore doesn't show the card at once.
      await step(() => store.softDelete("people", bo, admin));
      await step(() => store.restore("people", bo, admin));
      await step(approved);
      await step(() => store.exportAll());
    });
    expect(memory).toEqual(postgres);
    expect(memory[1]).toMatchObject({
      siteApprovedBy: "Ada Admin",
      siteRole: "President",
      siteRoleOrder: 1,
      showOnSite: true,
    });
    const checks = [5, 7, 10, 13, 16, 19, 21];
    expect(checks.map((index) => memory[index])).toEqual([
      true,
      false,
      false,
      false,
      false,
      true,
      true,
    ]);
    expect(memory[23]).toBe("brothers page");
    expect([25, 27, 30, 33].map((index) => memory[index])).toEqual([true, false, true, false]);
  });
});
