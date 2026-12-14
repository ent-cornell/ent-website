// The deployment settings in vercel.json: the daily backup cron and the ignore command that skips
// a git deploy when nothing under portal-api/ changed.
import { execFileSync, spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { matchRoute } from "../../lib/http/router.js";
import { PARAM_TESTS, ROUTES } from "../../lib/routes.js";

const vercel = JSON.parse(readFileSync(new URL("../../vercel.json", import.meta.url), "utf8"));
const API_PREFIX = "/api/portal/";

describe("crons", () => {
  it("calls the backup once a day", () => {
    expect(vercel.crons).toHaveLength(1);
    const [cron] = vercel.crons;
    expect(cron.path.startsWith(API_PREFIX)).toBe(true);
    const route = cron.path.slice(API_PREFIX.length);
    expect(matchRoute(ROUTES, route, "GET", PARAM_TESTS).entry.path).toBe("cron/backup");
    // Hobby plans allow one run a day: a fixed minute and hour, every day.
    expect(cron.schedule).toMatch(/^\d{1,2} \d{1,2} \* \* \*$/);
  });
});

describe("ignoreCommand", () => {
  const root = mkdtempSync(join(tmpdir(), "portal-ignore-"));
  afterAll(() => rmSync(root, { recursive: true, force: true }));

  // Exit 0 skips the build; anything else builds.
  function ignore(cwd, env = {}) {
    const result = spawnSync("sh", ["-c", vercel.ignoreCommand], {
      cwd,
      env: { PATH: process.env.PATH, GIT_CEILING_DIRECTORIES: root, ...env },
    });
    return result.status;
  }

  const GIT_CONFIG = [
    "user.name=Test",
    "user.email=test@example.com",
    "commit.gpgsign=false",
    "core.hooksPath=/dev/null",
  ].flatMap((setting) => ["-c", setting]);

  function git(cwd, ...args) {
    return execFileSync("git", [...GIT_CONFIG, ...args], { cwd, encoding: "utf8" }).trim();
  }

  function commit(repo, file, text) {
    writeFileSync(join(repo, file), text);
    git(repo, "add", "-A");
    git(repo, "commit", "-q", "-m", `change ${file}`);
    return git(repo, "rev-parse", "HEAD");
  }

  it("builds a CLI deploy, which uploads no .git folder", () => {
    const upload = join(root, "upload");
    mkdirSync(upload);
    expect(ignore(upload)).toBe(1);
  });

  it("skips a git deploy when nothing under portal-api changed, and builds when it did", () => {
    const repo = join(root, "repo");
    const api = join(repo, "portal-api");
    mkdirSync(api, { recursive: true });
    git(repo, "init", "-q");
    commit(repo, "portal-api/index.js", "one");
    const first = commit(repo, "README.md", "site");
    expect(ignore(api)).toBe(0);

    commit(repo, "portal-api/index.js", "two");
    expect(ignore(api)).toBe(1);

    commit(repo, "README.md", "site again");
    expect(ignore(api)).toBe(0);
    // Against the last deployed commit, the earlier portal-api change still counts.
    expect(ignore(api, { VERCEL_GIT_PREVIOUS_SHA: first })).toBe(1);
    // A previous commit the clone doesn't have means build.
    expect(ignore(api, { VERCEL_GIT_PREVIOUS_SHA: "0".repeat(40) })).toBe(1);
  });
});
