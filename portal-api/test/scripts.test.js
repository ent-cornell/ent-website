// The db:* scripts, run as an operator runs them, on the test database. They are the only
// code that writes member data to files or prints anything about it, so their guards are
// pinned here: counts only, never contents; no file inside a git working tree; no reset of
// anything but the local dev database.
// helpers.js comes first: its guard stops a run that is not on a *_test database.
import { minimal, newId, testDatabase } from "./store/helpers.js";
import { execFile, spawn } from "node:child_process";
import { mkdir, mkdtemp, readFile, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { verifyPassword } from "../lib/auth/password.js";

const db = testDatabase();
const PORTAL_API = fileURLToPath(new URL("..", import.meta.url));
const execFileAsync = promisify(execFile);

// node scripts/<name> from portal-api, as npm runs it; DATABASE_URL is the test database.
async function script(name, args = [], env = {}) {
  try {
    const { stdout, stderr } = await execFileAsync(process.execPath, [`scripts/${name}`, ...args], {
      cwd: PORTAL_API,
      env: { ...process.env, ...env },
    });
    return { code: 0, stdout, stderr };
  } catch (error) {
    return { code: error.code, stdout: error.stdout, stderr: error.stderr };
  }
}

// The same, with `input` piped to the script's stdin.
function piped(name, input) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [`scripts/${name}`], { cwd: PORTAL_API });
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (chunk) => (stdout += chunk));
    child.stderr.on("data", (chunk) => (stderr += chunk));
    child.on("error", reject);
    child.on("close", (code) => resolve({ code, stdout, stderr }));
    child.stdin.end(input);
  });
}

describe("db:migrate", () => {
  it("reports a migrated database as up to date, without its credentials", async () => {
    const run = await script("migrate.mjs");
    expect(run).toMatchObject({ code: 0, stderr: "" });
    expect(run.stdout).toMatch(/^Migrating [^\s/]+\/\w+_test$/m);
    expect(run.stdout).toContain("Already up to date.");
    // host:port/database only: no user:password@ from the URL.
    expect(run.stdout).not.toContain("@");
  });

  it("refuses a pooled connection string before connecting", async () => {
    for (const host of [
      "ep-cool-name-pooler.us-east-2.aws.neon.tech",
      "aws-0-us-east-1.pooler.supabase.com",
    ]) {
      const run = await script("migrate.mjs", [], {
        DATABASE_URL: `postgres://user:secret@${host}:5432/ent?sslmode=require`,
      });
      expect(run.code).toBe(1);
      expect(run.stderr).toContain("[pooled_connection]");
      expect(run.stderr).toContain("unpooled connection string");
      expect(run.stderr).not.toContain("secret");
    }
  });
});

describe("db:seed and db:export", () => {
  let folder;
  beforeEach(async () => {
    folder = await mkdtemp(join(tmpdir(), "portal-scripts-"));
  });
  afterEach(() => rm(folder, { recursive: true, force: true }));

  it("round-trip a file, printing counts and never a record", async () => {
    const person = minimal("people", { name: "Zelda Sample" });
    const seed = join(folder, "seed.json");
    await writeFile(seed, JSON.stringify({ collections: { people: [person] } }));

    const imported = await script("import.mjs", [seed]);
    expect(imported).toMatchObject({ code: 0, stderr: "" });
    expect(imported.stdout).toMatch(/people: 1 inserted, 0 updated$/m);
    expect(imported.stdout).not.toContain("Zelda");
    expect(await db.store.get("people", person.id)).toMatchObject({ createdBy: "db:seed" });
    expect(await db.store.audit.list()).toMatchObject([
      { actor: "db:seed", action: "import", details: { counts: { people: { inserted: 1 } } } },
    ]);

    const target = join(folder, "export.json");
    const exported = await script("export.mjs", [target]);
    expect(exported).toMatchObject({ code: 0, stderr: "" });
    expect(exported.stdout).toMatch(/people: 1 record$/m);
    expect(exported.stdout).not.toContain("Zelda");
    expect((await stat(target)).mode & 0o777).toBe(0o600);
    const file = JSON.parse(await readFile(target, "utf8"));
    expect(file.collections.people).toMatchObject([{ id: person.id, name: "Zelda Sample" }]);
  });

  it("reports a bad seed file without echoing what is in it", async () => {
    const broken = join(folder, "broken.json");
    await writeFile(broken, '{"collections": {"people": [{"name": "Zelda Sample"');
    const parse = await script("import.mjs", [broken]);
    expect(parse.code).toBe(1);
    expect(parse.stderr).toContain("is not valid JSON");
    expect(parse.stderr).not.toContain("Zelda");

    const badRef = join(folder, "bad-ref.json");
    const person = minimal("people", { name: "Zelda Sample", bigId: newId("people") });
    await writeFile(badRef, JSON.stringify({ collections: { people: [person] } }));
    const ref = await script("import.mjs", [badRef]);
    expect(ref.code).toBe(1);
    expect(ref.stderr).toContain('"reason":"invalid_ref"');
    expect(ref.stderr).not.toContain("Zelda");
    expect(await db.store.list("people")).toEqual([]);

    // The checks POST /admin/import runs: a value the portal would refuse never gets in.
    const unchecked = join(folder, "unchecked.json");
    const bad = minimal("people", { name: "Zelda Sample", linkedin: "javascript:alert('Zelda')" });
    await writeFile(unchecked, JSON.stringify({ collections: { people: [bad] } }));
    const checked = await script("import.mjs", [unchecked]);
    expect(checked.code).toBe(1);
    expect(checked.stderr).toContain('"people.0.linkedin":"must be an http(s) link"');
    expect(checked.stderr).not.toContain("Zelda");
    expect(await db.store.list("people")).toEqual([]);
  });

  it("keep a venture's approval for entcornell.com, from an export or as siteApproved", async () => {
    const exported = minimal("ventures", {
      name: "Approved Example",
      showOnSite: true,
      siteApprovedAt: "2026-12-01T12:00:00.000Z",
      siteApprovedBy: "migration 0009",
    });
    const ticked = minimal("ventures", { name: "Ticked Example", siteApproved: true });
    const waiting = minimal("ventures", { name: "Waiting Example", showOnSite: true });
    const seed = join(folder, "seed.json");
    const ventures = [exported, ticked, waiting];
    await writeFile(seed, JSON.stringify({ collections: { ventures } }));

    expect(await script("import.mjs", [seed])).toMatchObject({ code: 0, stderr: "" });
    // Unchanged since approval in the file, it stays so: the approval time moves up to the
    // import's write, which gives the venture a new updatedAt.
    const imported = await db.store.get("ventures", exported.id);
    expect(imported.siteApprovedBy).toBe("migration 0009");
    expect(imported.siteApprovedAt >= imported.updatedAt).toBe(true);
    expect(await db.store.get("ventures", ticked.id)).toMatchObject({
      siteApprovedAt: expect.any(String),
      siteApprovedBy: "db:seed",
    });
    expect(await db.store.get("ventures", waiting.id)).toMatchObject({
      siteApprovedAt: null,
      siteApprovedBy: null,
    });

    const target = join(folder, "export.json");
    expect(await script("export.mjs", [target])).toMatchObject({ code: 0, stderr: "" });
    const file = JSON.parse(await readFile(target, "utf8"));
    expect(file.collections.ventures.find((item) => item.id === exported.id)).toMatchObject({
      siteApprovedAt: imported.siteApprovedAt,
      siteApprovedBy: "migration 0009",
    });
  });

  it("restore a backup's deletions, and leave records deleted here alone", async () => {
    const kept = minimal("people", { name: "Kept Example" });
    const gone = { ...minimal("people"), deletedAt: "2026-02-01T00:00:00.000Z" };
    const here = await db.store.create("people", minimal("people", { name: "Deleted Here" }));
    await db.store.softDelete("people", here.id, { actor: "Admin" });
    const seed = join(folder, "backup.json");
    const back = { id: here.id, name: "Back Again", status: "active" };
    await writeFile(seed, JSON.stringify({ collections: { people: [kept, gone, back] } }));

    const run = await script("import.mjs", [seed]);
    expect(run).toMatchObject({ code: 0, stderr: "" });
    expect(run.stdout).toMatch(
      /people: 2 inserted, 0 updated, 1 skipped \(deleted in the database\)$/m,
    );
    expect(await db.store.get("people", gone.id, { includeDeleted: true })).toMatchObject({
      deletedAt: "2026-02-01T00:00:00.000Z",
    });
    expect(await db.store.get("people", here.id, { includeDeleted: true })).toMatchObject({
      name: "Deleted Here",
    });
  });

  it("refuses to write an export inside a git working tree", async () => {
    const inRepo = join(PORTAL_API, "leak.json");
    const repo = await script("export.mjs", [inRepo]);
    expect(repo.code).toBe(1);
    expect(repo.stderr).toContain("Refusing to write member data inside the repository");
    await expect(stat(inRepo)).rejects.toMatchObject({ code: "ENOENT" });

    await mkdir(join(folder, ".git"));
    await mkdir(join(folder, "nested"));
    const inTree = join(folder, "nested", "leak.json");
    const tree = await script("export.mjs", [inTree]);
    expect(tree.code).toBe(1);
    expect(tree.stderr).toContain("inside the git working tree");
    await expect(stat(inTree)).rejects.toMatchObject({ code: "ENOENT" });
  });
});

describe("db:brothers-page", () => {
  let folder;
  beforeEach(async () => {
    folder = await mkdtemp(join(tmpdir(), "portal-brothers-"));
  });
  afterEach(() => rm(folder, { recursive: true, force: true }));

  // A page in BrothersData.js's shape, with made-up people.
  const PAGE = `
    export const eboard = [
      { role: "President", name: "Ada Example", email: "ae123@cornell.edu",
        image: "/headshots-fall2026/ada.webp", style: { objectPosition: "center 35%" } },
      { role: "VP Finance", name: "Bo Example", email: "bo@example.com",
        image: "/headshots-fall2026/bo.webp", style: { objectPosition: "center 20" } },
      { role: "VP Gone", name: "Hidden Entry", email: "hid@example.com", hidden: true },
    ];
    export const brotherhood = [
      { className: "Xi Class", members: [
        { name: "Ada Example", email: "ae123@cornell.edu", image: "/headshots-fall2026/ada.webp",
          style: { objectPosition: "center 50%" } },
        { name: "Cy Example", email: "cy@cornell.edu", image: "/headshots-fall2026/cy.webp" },
        { name: "Nobody Here", email: "nh1@cornell.edu", image: "/headshots-fall2026/nh.webp" },
      ] },
    ];
  `;

  it("matches the page's people by email, NetID and name, and a second run changes nothing", async () => {
    const data = join(folder, "BrothersData.js");
    await writeFile(data, PAGE);
    const ada = await db.store.create(
      "people",
      minimal("people", {
        name: "Ada Example",
        netid: "ae123",
        email: "ada@example.com",
        pledgeClass: "Xi",
      }),
    );
    const bo = await db.store.create(
      "people",
      minimal("people", {
        name: "Bo Example",
        email: "bo@example.com",
        photo: "/headshots-fall2026/own.webp",
      }),
    );
    const cy = await db.store.create(
      "people",
      minimal("people", { name: "Cy Example", pledgeClass: "Xi" }),
    );
    const other = await db.store.create("people", minimal("people", { name: "Dee Other" }));

    const dry = await script("brothers-page.mjs", ["--dry-run", "--data", data]);
    expect(dry).toMatchObject({ code: 0, stderr: "" });
    expect(dry.stdout).toContain("would change: 3");
    expect(dry.stdout).toContain("Dry run: nothing was written.");
    expect((await db.store.get("people", ada.id)).showOnSite).toBe(false);

    const first = await script("brothers-page.mjs", ["--data", data]);
    expect(first).toMatchObject({ code: 0, stderr: "" });
    expect(first.stdout).toContain("entries on the page: 5");
    expect(first.stdout).toContain("people matched: 3");
    expect(first.stdout).toContain("changed: 3");
    expect(first.stdout).toContain("approved: 2");
    expect(first.stdout).toContain("not matched: 1\n    Nobody Here");
    // Ada was matched by NetID and her portal email is another one, and Cy by name with none:
    // their emails stay private.
    expect(first.stdout).toContain(
      "email left off (the portal's email is not the page's): 2\n    Ada Example\n    Cy Example",
    );
    // Bo's portal photo is not the page's: an admin looks first.
    expect(first.stdout).toContain(
      "waiting for an admin (the portal differs from the page): 1\n    Bo Example",
    );
    // Names from the database never print: only the file's entries do.
    expect(first.stdout).not.toContain("Dee Other");

    expect(await db.store.get("people", ada.id)).toMatchObject({
      showOnSite: true,
      showEmailOnSite: false,
      photoFocus: 35,
      siteRole: "President",
      siteRoleOrder: 1,
      photo: "/headshots-fall2026/ada.webp",
      siteApprovedBy: "brothers page",
      updatedBy: "brothers page",
    });
    expect(await db.store.get("people", bo.id)).toMatchObject({
      showOnSite: true,
      showEmailOnSite: true,
      photoFocus: 20,
      siteRole: "VP Finance",
      siteRoleOrder: 2,
      photo: "/headshots-fall2026/own.webp",
      siteApprovedAt: null,
    });
    expect(await db.store.get("people", cy.id)).toMatchObject({
      showOnSite: true,
      siteRole: null,
      photoFocus: null,
      photo: "/headshots-fall2026/cy.webp",
      siteApprovedBy: "brothers page",
    });
    expect(await db.store.get("people", other.id)).toMatchObject({
      showOnSite: false,
      siteApprovedAt: null,
    });

    const versions = (await db.store.list("people")).map((person) => person.version);
    const second = await script("brothers-page.mjs", ["--data", data]);
    expect(second.stdout).toContain("changed: 0");
    expect(second.stdout).toContain("left as they are (brought in before, or chose already): 3");
    expect((await db.store.list("people")).map((person) => person.version)).toEqual(versions);
  });

  it("brings in each card's note and its place in the pledge class", async () => {
    const data = join(folder, "BrothersData.js");
    await writeFile(
      data,
      `
        export const eboard = [
          { role: "President", name: "Ann Example", image: "/headshots-fall2026/ann.webp" },
        ];
        export const brotherhood = [
          { className: "Xi Class", members: [
            { name: "Zed Example", image: "/headshots-fall2026/zed.webp", extra: " Currently Away " },
            { name: "Gone Example", hidden: true },
            { name: "Ann Example", image: "/headshots-fall2026/ann.webp",
              extra: "Director of Examples" },
          ] },
        ];
      `,
    );
    const zed = await db.store.create(
      "people",
      minimal("people", { name: "Zed Example", pledgeClass: "Xi", status: "away" }),
    );
    const ann = await db.store.create(
      "people",
      minimal("people", { name: "Ann Example", pledgeClass: "Xi" }),
    );
    const run = await script("brothers-page.mjs", ["--data", data]);
    expect(run).toMatchObject({ code: 0, stderr: "" });
    expect(run.stdout).toContain("approved: 2");
    expect(await db.store.get("people", zed.id)).toMatchObject({
      siteNote: "Currently Away",
      siteOrder: 1,
    });
    expect(await db.store.get("people", ann.id)).toMatchObject({
      siteNote: "Director of Examples",
      siteOrder: 2,
      siteRole: "President",
      siteRoleOrder: 1,
    });
  });

  it("approves a card that differs only in spacing or a page N/A, or shows one of a person's two entries", async () => {
    const data = join(folder, "BrothersData.js");
    await writeFile(
      data,
      `
        export const eboard = [
          { role: "President", name: "Eve Example", email: "eve@example.com",
            image: "/headshots-fall2025/eve.webp", involvement: "Big Red Hacks, Club Swim" },
        ];
        export const brotherhood = [
          { className: "Xi Class", members: [
            { name: "Eve Example", email: "eve@example.com",
              image: "/headshots-fall2026/eve.webp", involvement: "Big Red Hacks" },
            { name: "Fay Example", email: "fay@example.com",
              image: "/headshots-fall2026/fay.webp", involvement: "Club Swim,  Cornell Sun " },
            { name: "Gus Example", email: "gus@example.com",
              image: "/headshots-fall2026/gus.webp", involvement: "N/A" },
          ] },
        ];
      `,
    );
    const person = (fields) =>
      db.store.create("people", minimal("people", { pledgeClass: "Xi", ...fields }));
    // Eve's card has her class entry's photo and her e-board entry's text.
    const eve = await person({
      name: "Eve Example",
      email: "eve@example.com",
      photo: "/headshots-fall2026/eve.webp",
      involvement: "Big Red Hacks, Club Swim",
    });
    const fay = await person({
      name: "Fay Example",
      email: "fay@example.com",
      involvement: "Club Swim, Cornell Sun",
    });
    const gus = await person({ name: "Gus Example", email: "gus@example.com" });

    const run = await script("brothers-page.mjs", ["--data", data]);
    expect(run).toMatchObject({ code: 0, stderr: "" });
    expect(run.stdout).toContain("approved: 3");
    expect(run.stdout).toContain("waiting for an admin (the portal differs from the page): 0");
    for (const id of [eve.id, fay.id, gus.id]) {
      expect(await db.store.get("people", id)).toMatchObject({
        showOnSite: true,
        siteApprovedBy: "brothers page",
      });
    }
    expect(await db.store.get("people", eve.id)).toMatchObject({
      photo: "/headshots-fall2026/eve.webp",
      siteRole: "President",
    });
  });

  it("leaves waiting a card whose text matches none of the person's entries", async () => {
    const data = join(folder, "BrothersData.js");
    await writeFile(
      data,
      `
        export const eboard = [
          { role: "President", name: "Hal Example", email: "hal@example.com",
            image: "/headshots-fall2026/hal.webp", involvement: "Big Red Hacks" },
        ];
        export const brotherhood = [
          { className: "Xi Class", members: [
            { name: "Hal Example", email: "hal@example.com",
              image: "/headshots-fall2026/hal.webp", involvement: "Club Swim" },
          ] },
        ];
      `,
    );
    const hal = await db.store.create(
      "people",
      minimal("people", {
        name: "Hal Example",
        email: "hal@example.com",
        pledgeClass: "Xi",
        involvement: "Big Red Hacks, Club Swim",
      }),
    );

    const run = await script("brothers-page.mjs", ["--data", data]);
    expect(run.stdout).toContain("approved: 0");
    expect(run.stdout).toContain(
      "waiting for an admin (the portal differs from the page): 1\n    Hal Example",
    );
    expect(await db.store.get("people", hal.id)).toMatchObject({
      showOnSite: true,
      siteApprovedAt: null,
    });
  });

  it("is a one-time import: a later run keeps members' and admins' choices", async () => {
    const data = join(folder, "BrothersData.js");
    await writeFile(data, PAGE);
    const ada = await db.store.create(
      "people",
      minimal("people", { name: "Ada Example", email: "ae123@cornell.edu", pledgeClass: "Xi" }),
    );
    const cy = await db.store.create(
      "people",
      minimal("people", { name: "Cy Example", email: "cy@cornell.edu", pledgeClass: "Xi" }),
    );
    const first = await script("brothers-page.mjs", ["--data", data]);
    expect(first.stdout).toContain("approved: 2");
    // Cy turns the card and the email off; an admin edits Ada's role and takes her off.
    await db.store.update(
      "people",
      cy.id,
      { showOnSite: false, showEmailOnSite: false },
      { actor: "Cy Example", resetsSiteApproval: true },
    );
    await db.store.update(
      "people",
      ada.id,
      { siteRole: "Chair", siteRoleOrder: 4, photoFocus: 60, siteApproved: false },
      { actor: "Admin" },
    );
    const again = await script("brothers-page.mjs", ["--data", data]);
    expect(again.stdout).toContain("changed: 0");
    expect(await db.store.get("people", cy.id)).toMatchObject({
      showOnSite: false,
      showEmailOnSite: false,
    });
    expect(await db.store.get("people", ada.id)).toMatchObject({
      siteRole: "Chair",
      siteRoleOrder: 4,
      photoFocus: 60,
      siteApprovedAt: null,
    });
  });

  it("takes its own approval off a card changed since, as an API that keeps approvals would", async () => {
    const data = join(folder, "BrothersData.js");
    await writeFile(data, PAGE);
    const ada = await db.store.create(
      "people",
      minimal("people", { name: "Ada Example", email: "ae123@cornell.edu", pledgeClass: "Xi" }),
    );
    const cy = await db.store.create(
      "people",
      minimal("people", { name: "Cy Example", email: "cy@cornell.edu", pledgeClass: "Xi" }),
    );
    const first = await script("brothers-page.mjs", ["--data", data]);
    expect(first.stdout).toContain("approved: 2");
    // The API from before migration 0011 serves while the import runs: a member's rename and
    // another's new photo keep the approval, since that code knows nothing of it.
    await db.store.update("people", ada.id, { name: "Ada Renamed" }, { actor: "Ada Example" });
    await db.store.update(
      "people",
      cy.id,
      { photo: "/headshots-fall2026/other.webp" },
      { actor: "Cy Example" },
    );
    const dry = await script("brothers-page.mjs", ["--dry-run", "--data", data]);
    expect(dry.stdout).toContain(
      "approval to take off (changed since the import): 2\n    Ada Example\n    Cy Example",
    );
    expect((await db.store.get("people", cy.id)).siteApprovedBy).toBe("brothers page");

    const again = await script("brothers-page.mjs", ["--data", data]);
    expect(again).toMatchObject({ code: 0, stderr: "" });
    expect(again.stdout).toContain("changed: 0");
    // Names print from the file, never the database: Ada's new name stays out.
    expect(again.stdout).toContain(
      "approval taken off (changed since the import): 2\n    Ada Example\n    Cy Example",
    );
    expect(again.stdout).not.toContain("Ada Renamed");
    for (const id of [ada.id, cy.id]) {
      expect(await db.store.get("people", id)).toMatchObject({
        showOnSite: true,
        siteApprovedAt: null,
      });
    }
    // A card an admin approved again stays approved.
    await db.store.update("people", cy.id, { siteApproved: true }, { actor: "Admin" });
    const third = await script("brothers-page.mjs", ["--data", data]);
    expect(third.stdout).toContain("approval taken off (changed since the import): 0");
    expect((await db.store.get("people", cy.id)).siteApprovedBy).toBe("Admin");
  });

  it("keeps its approval on a card whose member changed only what the API lets them change", async () => {
    const data = join(folder, "BrothersData.js");
    await writeFile(data, PAGE);
    const cy = await db.store.create(
      "people",
      minimal("people", { name: "Cy Example", email: "cy@cornell.edu", pledgeClass: "Xi" }),
    );
    const first = await script("brothers-page.mjs", ["--data", data]);
    expect(first.stdout).toContain("approved: 1");
    // Through the API: new majors and hobbies, and the name in other letter case, keep it.
    await db.store.update(
      "people",
      cy.id,
      { majors: "History", hobbies: "Rowing", name: "cy example" },
      { actor: "Cy Example", resetsSiteApproval: true },
    );
    expect((await db.store.get("people", cy.id)).siteApprovedBy).toBe("brothers page");

    const again = await script("brothers-page.mjs", ["--data", data]);
    expect(again).toMatchObject({ code: 0, stderr: "" });
    expect(again.stdout).toContain("approval taken off (changed since the import): 0");
    expect(again.stdout).toContain("approval taken off (no longer matches an entry): 0");
    expect(await db.store.get("people", cy.id)).toMatchObject({
      siteApprovedBy: "brothers page",
      majors: "History",
    });
  });

  it("takes its own approval off a board member's new class and a new email the card shows", async () => {
    const data = join(folder, "BrothersData.js");
    await writeFile(data, PAGE);
    // Ada is on the e-board and in the Xi Class; the page shows Cy's email.
    const ada = await db.store.create(
      "people",
      minimal("people", { name: "Ada Example", email: "ae123@cornell.edu", pledgeClass: "Xi" }),
    );
    const cy = await db.store.create(
      "people",
      minimal("people", { name: "Cy Example", email: "cy@cornell.edu", pledgeClass: "Xi" }),
    );
    const first = await script("brothers-page.mjs", ["--data", data]);
    expect(first.stdout).toContain("approved: 2");
    expect(await db.store.get("people", cy.id)).toMatchObject({ showEmailOnSite: true });
    // Through the API from before migration 0011, which knows nothing of approvals.
    await db.store.update("people", ada.id, { pledgeClass: "Omega" }, { actor: "Ada Example" });
    await db.store.update(
      "people",
      cy.id,
      { email: "cy.personal@example.com" },
      { actor: "Cy Example" },
    );
    const again = await script("brothers-page.mjs", ["--data", data]);
    expect(again).toMatchObject({ code: 0, stderr: "" });
    expect(again.stdout).toContain(
      "approval taken off (changed since the import): 2\n    Ada Example\n    Cy Example",
    );
    expect(again.stdout).not.toContain("cy.personal");
    for (const id of [ada.id, cy.id]) {
      expect(await db.store.get("people", id)).toMatchObject({
        showOnSite: true,
        siteApprovedAt: null,
      });
    }
  });

  it("takes its own approval off an email turned on that the page shows two ways", async () => {
    const data = join(folder, "BrothersData.js");
    // Dee's e-board card and class card show different addresses, so the import leaves the
    // email off.
    await writeFile(
      data,
      `
        export const eboard = [
          { role: "President", name: "Dee Example", email: "dee@example.com",
            image: "/headshots-fall2026/dee.webp" },
        ];
        export const brotherhood = [
          { className: "Alpha Beta Class", members: [
            { name: "Dee Example", email: "dee.class@example.com",
              image: "/headshots-fall2026/dee.webp" },
          ] },
        ];
      `,
    );
    // A class name with a run of spaces is still the page's class.
    const dee = await db.store.create(
      "people",
      minimal("people", {
        name: "Dee Example",
        email: "dee@example.com",
        pledgeClass: "Alpha  Beta",
      }),
    );
    const first = await script("brothers-page.mjs", ["--data", data]);
    expect(first.stdout).toContain("approved: 1");
    expect(first.stdout).toContain("email left off (the portal's email is not the page's): 1");
    expect(await db.store.get("people", dee.id)).toMatchObject({
      showEmailOnSite: false,
      siteApprovedBy: "brothers page",
    });
    // Through the API from before migration 0011, Dee turns the email on.
    await db.store.update("people", dee.id, { showEmailOnSite: true }, { actor: "Dee Example" });
    const again = await script("brothers-page.mjs", ["--data", data]);
    expect(again).toMatchObject({ code: 0, stderr: "" });
    expect(again.stdout).toContain(
      "approval taken off (changed since the import): 1\n    Dee Example",
    );
    expect((await db.store.get("people", dee.id)).siteApprovedAt).toBeNull();
  });

  it("leaves waiting a board member whose class isn't the one the page lists them under", async () => {
    const data = join(folder, "BrothersData.js");
    await writeFile(data, PAGE);
    // Her e-board entry names no class and matches her card; her class entry says Xi.
    const ada = await db.store.create(
      "people",
      minimal("people", { name: "Ada Example", email: "ae123@cornell.edu", pledgeClass: "Omega" }),
    );
    const run = await script("brothers-page.mjs", ["--data", data]);
    expect(run).toMatchObject({ code: 0, stderr: "" });
    expect(run.stdout).toContain("approved: 0");
    expect(run.stdout).toContain("waiting for an admin (the portal differs from the page): 1");
    expect(await db.store.get("people", ada.id)).toMatchObject({
      showOnSite: true,
      siteApprovedAt: null,
    });
  });

  it("takes its own approval off a card that no longer matches any entry on the page", async () => {
    const data = join(folder, "BrothersData.js");
    await writeFile(data, PAGE);
    const cy = await db.store.create(
      "people",
      minimal("people", { name: "Cy Example", email: "cy@cornell.edu", pledgeClass: "Xi" }),
    );
    const first = await script("brothers-page.mjs", ["--data", data]);
    expect(first.stdout).toContain("approved: 1");
    // Through the API from before migration 0011, a new name and email keep the approval, and
    // the card then matches nothing on the page.
    await db.store.update(
      "people",
      cy.id,
      { name: "Cyrus Renamed", email: "cyrus@example.com" },
      { actor: "Cy Example" },
    );
    const dry = await script("brothers-page.mjs", ["--dry-run", "--data", data]);
    expect(dry.stdout).toContain("approval to take off (no longer matches an entry): 1");
    expect((await db.store.get("people", cy.id)).siteApprovedAt).not.toBeNull();

    const again = await script("brothers-page.mjs", ["--data", data]);
    expect(again).toMatchObject({ code: 0, stderr: "" });
    expect(again.stdout).toContain("approval taken off (no longer matches an entry): 1");
    expect(again.stdout).not.toContain("Cyrus Renamed");
    expect(await db.store.get("people", cy.id)).toMatchObject({
      showOnSite: true,
      siteApprovedAt: null,
    });
    const third = await script("brothers-page.mjs", ["--data", data]);
    expect(third.stdout).toContain("approval taken off (no longer matches an entry): 0");
  });

  it("keeps a portal email that differs private, sends changed cards to an admin and skips alumni", async () => {
    const data = join(folder, "BrothersData.js");
    await writeFile(
      data,
      `
      export const eboard = [];
      export const brotherhood = [
        { className: "Xi Class", members: [
          { name: "Robin Sample", email: "robin.sample@gmail.com", year: "2028",
            major: "Economics", involvement: "Debate", image: "/headshots-fall2026/robin.webp" },
          { name: "Sam Sample", email: "ss1@cornell.edu", involvement: "Rowing",
            image: "/headshots-fall2026/sam.webp" },
          { name: "Kai Sample", email: "kai@example.com", image: "/headshots-fall2026/kai.webp" },
        ] },
      ];
    `,
    );
    const robin = await db.store.create(
      "people",
      minimal("people", {
        name: "Robin Sample",
        email: "rs999@cornell.edu",
        pledgeClass: "Xi",
        gradYear: 2028,
        majors: "Economics",
        involvement: "Debate",
      }),
    );
    const sam = await db.store.create(
      "people",
      minimal("people", {
        name: "Sam Sample",
        netid: "ss1",
        email: "ss1@cornell.edu",
        pledgeClass: "Xi",
        involvement: "A members-only note",
      }),
    );
    const kai = await db.store.create(
      "people",
      minimal("people", { name: "Kai Sample", status: "alumni", pledgeClass: "Xi" }),
    );
    const run = await script("brothers-page.mjs", ["--data", data]);
    expect(run).toMatchObject({ code: 0, stderr: "" });
    expect(run.stdout).toContain(
      "email left off (the portal's email is not the page's): 1\n    Robin Sample",
    );
    expect(run.stdout).toContain(
      "waiting for an admin (the portal differs from the page): 1\n    Sam Sample",
    );
    expect(run.stdout).toContain("not current members, left off: 1\n    Kai Sample");
    expect(await db.store.get("people", robin.id)).toMatchObject({
      showOnSite: true,
      showEmailOnSite: false,
      siteApprovedBy: "brothers page",
    });
    expect(await db.store.get("people", sam.id)).toMatchObject({
      showOnSite: true,
      showEmailOnSite: true,
      siteApprovedAt: null,
    });
    expect(await db.store.get("people", kai.id)).toMatchObject({
      showOnSite: false,
      showEmailOnSite: false,
      siteApprovedAt: null,
      photo: null,
    });
  });

  it("refuses an unknown option", async () => {
    const run = await script("brothers-page.mjs", ["--force"]);
    expect(run.code).toBe(1);
    expect(run.stderr).toContain("Usage: npm run db:brothers-page");
  });
});

describe("db:reset", () => {
  it("does nothing without --yes", async () => {
    const run = await script("reset.mjs");
    expect(run.code).toBe(1);
    expect(run.stderr).toContain("npm run db:reset -- --yes");
  });

  it("only ever resets the local dev database", async () => {
    await db.store.create("people", minimal("people"));
    const onTest = await script("reset.mjs", ["--yes"]);
    expect(onTest.code).toBe(1);
    expect(onTest.stderr).toContain("only resets the dev database ent_portal");

    const remote = await script("reset.mjs", ["--yes"], {
      DATABASE_URL: "postgres://ent:ent@db.example.com:5432/ent_portal",
    });
    expect(remote.code).toBe(1);
    expect(remote.stderr).toContain("only resets a database on this machine");

    const vercel = await script("reset.mjs", ["--yes"], { VERCEL: "1" });
    expect(vercel.code).toBe(1);
    expect(vercel.stderr).toContain("never runs on Vercel");
    expect(await db.store.list("people")).toHaveLength(1);
  });
});

describe("hash-password", () => {
  it("prints the hash sign-in checks against, and never the password", async () => {
    const run = await piped("hash-password.mjs", "a brand new password\n");
    expect(run).toMatchObject({ code: 0, stderr: "" });
    const hash = run.stdout.trim();
    expect(hash).toMatch(/^scrypt:32768:8:1:[A-Za-z0-9_-]{22}:[A-Za-z0-9_-]{43}$/);
    expect(run.stdout).not.toContain("brand new");
    expect(await verifyPassword("a brand new password", hash)).toBe(true);

    const short = await piped("hash-password.mjs", "short\n");
    expect(short).toMatchObject({ code: 1, stdout: "" });
    expect(short.stderr).toContain("at least 8 characters");
  });
});
