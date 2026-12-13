// The db:* scripts, run as an operator runs them, on the test database. They are the only
// code that writes member data to files or prints anything about it, so their guards are
// pinned here: counts only, never contents; no file inside a git working tree; no reset of
// anything but the local dev database.
// helpers.js comes first: its guard stops a run that is not on a *_test database.
import { minimal, newId, testDatabase } from "./store/helpers.js";
import { execFile } from "node:child_process";
import { mkdir, mkdtemp, readFile, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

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

describe("db:migrate", () => {
  it("reports a migrated database as up to date, without its credentials", async () => {
    const run = await script("migrate.mjs");
    expect(run).toMatchObject({ code: 0, stderr: "" });
    expect(run.stdout).toMatch(/^Migrating [^\s/]+\/\w+_test$/m);
    expect(run.stdout).toContain("Already up to date.");
    // host:port/database only: no user:password@ from the URL.
    expect(run.stdout).not.toContain("@");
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
