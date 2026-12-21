import { execFileSync } from "node:child_process";
import {
  copyFileSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  rmSync,
  symlinkSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { changedPaths, isContentPath, main, planCheck } from "./check-content.mjs";

const ROOT = join(import.meta.dirname, "..");

// Git hands GIT_DIR and GIT_INDEX_FILE to hooks and to `git rebase -x`. Left set, the throwaway
// repos below would write into the repo that runs the tests.
const gitVariables = Object.entries(process.env).filter(([key]) => key.startsWith("GIT_"));
beforeAll(() => gitVariables.forEach(([key]) => delete process.env[key]));
afterAll(() => gitVariables.forEach(([key, value]) => (process.env[key] = value)));

const IDENTITY = {
  GIT_AUTHOR_NAME: "Test",
  GIT_AUTHOR_EMAIL: "test@example.com",
  GIT_COMMITTER_NAME: "Test",
  GIT_COMMITTER_EMAIL: "test@example.com",
};
const made = [];
afterEach(() => {
  made.splice(0).forEach((dir) => rmSync(dir, { recursive: true, force: true }));
  vi.restoreAllMocks();
});

// A throwaway repo whose branch main holds these files.
function repo(files) {
  const dir = mkdtempSync(join(tmpdir(), "check-content-"));
  made.push(dir);
  const git = (...args) =>
    execFileSync("git", ["-c", "core.hooksPath=/dev/null", "-c", "commit.gpgsign=false", ...args], {
      cwd: dir,
      env: { ...process.env, ...IDENTITY },
      stdio: "pipe",
    });
  const write = (path, text = path) => {
    mkdirSync(dirname(join(dir, path)), { recursive: true });
    writeFileSync(join(dir, path), text);
  };
  git("init", "-q", "-b", "main");
  files.forEach((path) => write(path));
  git("add", "-A");
  git("commit", "-q", "-m", "start");
  return { dir, git, write };
}

describe("isContentPath", () => {
  it("agrees with src/readme.test.js on every .js file in src/components", () => {
    const files = ["", "founders/", "portal/"].flatMap((dir) =>
      readdirSync(join(ROOT, "src/components", dir), { withFileTypes: true })
        .filter((entry) => entry.isFile() && entry.name.endsWith(".js"))
        .map((entry) => `src/components/${dir}${entry.name}`),
    );
    const listedInReadme = (path) =>
      /Data\.js$/.test(path) || /\/(recruitmentEvents|applicationConfig)\.js$/.test(path);
    expect(files.filter((path) => isContentPath(path) !== listedInReadme(path))).toEqual([]);
    expect(files.filter(isContentPath).length).toBeGreaterThan(5);
  });

  it("counts public/, docs/ and Markdown as content", () => {
    const paths = [
      "public/newsletters/issue9/1.webp",
      "public/robots.txt",
      "docs/readme/home.webp",
      "README.md",
      "CHANGELOG.md",
      "portal-api/README.md",
    ];
    expect(paths.filter((path) => !isContentPath(path))).toEqual([]);
  });

  it("leaves code, styles, tests, config and scripts to the full check", () => {
    const paths = [
      "src/App.jsx",
      "src/components/Newsletter.jsx",
      "src/components/TeamData.jsx",
      "src/components/Newsletter.css",
      "src/components/portal/api.js",
      "src/components/BrothersData.test.js",
      "src/components/deeper/moreData.js",
      "src/content.test.js",
      "index.html",
      "package.json",
      "package-lock.json",
      "vercel.json",
      ".github/workflows/ci.yml",
      "scripts/optimize-images.mjs",
    ];
    expect(paths.filter(isContentPath)).toEqual([]);
  });
});

describe("planCheck", () => {
  it("checks the formatting of what still exists and tests the content files it touched", () => {
    const changed = [
      "README.md",
      "public/old.webp",
      "public/new.webp",
      "src/components/NewsletterData.js",
    ];
    expect(planCheck(changed, { exists: (path) => path !== "public/old.webp" })).toEqual({
      fullCheck: [],
      formatFiles: ["README.md", "public/new.webp", "src/components/NewsletterData.js"],
      testFiles: ["src/content.test.js", "src/readme.test.js", "src/components/NewsletterData.js"],
      skipPortalTests: true,
    });
  });

  it("runs the portal's tests only when the portal's own content changed", () => {
    const exists = () => true;
    expect(planCheck(["src/components/BrothersData.js"], { exists }).skipPortalTests).toBe(true);
    const history = planCheck(["src/components/portal/historyData.js"], { exists });
    expect(history.skipPortalTests).toBe(false);
  });

  it("asks for the full check for code, and for a content file deleted on disk or in git", () => {
    const changed = [
      "README.md",
      "src/App.jsx",
      "src/components/NewsletterData.js",
      "src/components/BrothersData.js",
    ];
    const plan = planCheck(changed, {
      exists: (path) => path !== "src/components/NewsletterData.js",
      deleted: ["src/components/BrothersData.js"],
    });
    expect(plan.fullCheck).toEqual([
      "src/App.jsx",
      "src/components/NewsletterData.js",
      "src/components/BrothersData.js",
    ]);
  });
});

describe("changedPaths", () => {
  it("lists every change since the branch left main, and nothing main did later", () => {
    const files = ["a.md", "b.md", "c.md", "d.md", "e.md", "f.md", "h.md", "i.md"];
    const { dir, git, write } = repo(files);
    write(".gitignore", "ignored/\n");
    git("add", ".gitignore");
    git("commit", "-q", "-m", "ignore");
    git("switch", "-q", "-c", "edit");
    write("a.md", "committed");
    write("h.md", "committed");
    git("commit", "-q", "-am", "edit a and h");
    git("switch", "-q", "main");
    write("f.md", "main moved on");
    git("commit", "-q", "-am", "main");
    git("switch", "-q", "edit");

    write("b.md", "staged");
    git("add", "b.md");
    write("c.md", "not staged");
    unlinkSync(join(dir, "d.md"));
    mkdirSync(join(dir, "docs"));
    git("mv", "e.md", "docs/e.md");
    write("new/g.md", "untracked");
    write("ignored/x.md", "ignored");
    // Undone since, but still carried by the branch: h.md in a commit, i.md in the index.
    git("checkout", "main", "--", "h.md");
    write("i.md", "staged");
    git("add", "i.md");
    write("i.md", "i.md");

    expect(changedPaths(dir)).toEqual({
      paths: ["a.md", "b.md", "c.md", "d.md", "docs/e.md", "e.md", "h.md", "i.md", "new/g.md"],
      deleted: ["d.md", "e.md"],
    });
  });

  it("compares with origin/main when the local main is behind it", () => {
    const { dir, git, write } = repo(["a.md", "b.md"]);
    write("b.md", "main moved on");
    git("commit", "-q", "-am", "main");
    git("update-ref", "refs/remotes/origin/main", "HEAD");
    git("switch", "-q", "-c", "edit");
    git("branch", "-f", "main", "HEAD~1");
    write("a.md", "edited");
    expect(changedPaths(dir).paths).toEqual(["a.md"]);
  });

  it("says so when there is no main to compare with", () => {
    const { dir, git } = repo(["a.md"]);
    git("branch", "-m", "main", "trunk");
    expect(() => changedPaths(dir)).toThrow("found neither origin/main nor main");
  });
});

describe("main", () => {
  // A content repo on a branch off main, with the two tools the check calls directly.
  function site() {
    const files = [
      "README.md",
      "src/App.jsx",
      "src/components/NewsletterData.js",
      "src/components/portal/historyData.js",
    ];
    const clone = repo(files);
    clone.write(".gitignore", "node_modules\n");
    clone.git("add", ".gitignore");
    clone.git("commit", "-q", "-m", "ignore node_modules");
    clone.write("node_modules/.bin/vitest", "");
    clone.write("node_modules/.bin/prettier", "");
    clone.git("switch", "-q", "-c", "edit");
    return clone;
  }
  function output() {
    const out = vi.spyOn(process.stdout, "write").mockImplementation(() => true);
    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    return () => [...out.mock.calls, ...err.mock.calls].map(([text]) => text).join("\n");
  }

  it("runs every step for a content change, with only that change's tests", () => {
    const { dir, write } = site();
    write("src/components/NewsletterData.js", "edited");
    write("README.md", "edited");
    const run = vi.fn(() => true);
    const text = output();
    expect(main(dir, run)).toBe(0);
    expect(run.mock.calls).toEqual([
      ["npm", ["run", "--silent", "lint"]],
      [
        join(dir, "node_modules/.bin/prettier"),
        [
          "--check",
          "--ignore-unknown",
          "--no-error-on-unmatched-pattern",
          "README.md",
          "src/components/NewsletterData.js",
        ],
      ],
      [
        join(dir, "node_modules/.bin/vitest"),
        [
          "related",
          "--run",
          "--exclude",
          "src/components/portal/**",
          "src/content.test.js",
          "src/readme.test.js",
          "src/components/NewsletterData.js",
        ],
      ],
      ["npm", ["run", "--silent", "deadcode"]],
      ["npm", ["run", "--silent", "build"]],
    ]);
    expect(text()).toContain("check:content passed.");
  });

  it("fails when a step fails, and names it", () => {
    const { dir, write } = site();
    write("src/components/NewsletterData.js", "edited");
    const run = vi.fn((command, args) => args[0] !== "related");
    const text = output();
    expect(main(dir, run)).toBe(1);
    expect(run).toHaveBeenCalledTimes(5);
    expect(text()).toContain("check:content failed: tests.");
  });

  it("sends code and deleted content files to the full check, and runs nothing", () => {
    const { dir, git, write } = site();
    write("src/App.jsx", "edited");
    git("rm", "-q", "--cached", "src/components/NewsletterData.js");
    const run = vi.fn(() => true);
    const text = output();
    expect(main(dir, run)).toBe(1);
    expect(run).not.toHaveBeenCalled();
    expect(text()).toContain("  src/App.jsx\n");
    expect(text()).toContain("  src/components/NewsletterData.js (deleted)");
    expect(text()).toContain("npm run check && npm run build");
  });

  it("asks for npm ci when the project's tools aren't installed", () => {
    const { dir, write } = site();
    rmSync(join(dir, "node_modules"), { recursive: true });
    write("README.md", "edited");
    const run = vi.fn(() => true);
    const text = output();
    expect(main(dir, run)).toBe(1);
    expect(run).not.toHaveBeenCalled();
    expect(text()).toContain("Install them first: npm ci");
  });

  it("asks for the full check when it can't tell what changed", () => {
    const { dir, git } = repo(["a.md"]);
    git("branch", "-m", "main", "trunk");
    const run = vi.fn(() => true);
    const text = output();
    expect(main(dir, run)).toBe(1);
    expect(run).not.toHaveBeenCalled();
    expect(text()).toContain("Run the full check instead: npm run check && npm run build");
  });

  it("runs when node starts it through a symlinked folder", () => {
    const { dir, git } = repo(["README.md"]);
    mkdirSync(join(dir, "scripts"));
    copyFileSync(join(ROOT, "scripts/check-content.mjs"), join(dir, "scripts/check-content.mjs"));
    git("add", "-A");
    git("commit", "-q", "-m", "add the check");
    const link = `${dir}-link`;
    symlinkSync(dir, link);
    made.push(link);
    const stdout = execFileSync(process.execPath, [join(link, "scripts/check-content.mjs")], {
      encoding: "utf8",
    });
    expect(stdout).toBe("Nothing changed compared with main.\n");
  });
});
