#!/usr/bin/env node
// `npm run check:content`: the check for a content-only change, meaning the data files in the
// README's Update the content table, files in public/ or docs/, and Markdown. It runs what
// `npm run check && npm run build` runs, except that it checks the formatting of the changed
// files only and runs only their tests: the ones that import a changed content file, and the
// ones that read the repo from disk (images, README). CI still runs the full check on the pull
// request. A change that touches anything else, or deletes a content file, stops here and asks
// for the full check.
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, realpathSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(import.meta.dirname, "..");
const FULL_CHECK = "npm run check && npm run build";

// The content files src/readme.test.js makes the README list. That test writes the same rule
// out on its own: change the two together.
const CONTENT_FILE =
  /^src\/components\/(?:founders\/|portal\/)?(?:[^/]*Data|recruitmentEvents|applicationConfig)\.js$/;
// These read the repo from disk, so no import ties them to a changed file: they always run.
const ALWAYS_TESTED = ["src/content.test.js", "src/readme.test.js"];
// The portal's tests render the whole site through App.jsx (see src/test/memberApi.jsx), so
// every content file looks related to them. Of the content, they only cover the portal's own.
const PORTAL = "src/components/portal/";

export function isContentPath(path) {
  return (
    CONTENT_FILE.test(path) ||
    path.startsWith("public/") ||
    path.startsWith("docs/") ||
    path.endsWith(".md")
  );
}

// What to check for these changed paths. A deleted content file needs the full check too: the
// code that imported it changes with it, and no test can be traced to a file that is gone.
export function planCheck(changed, { exists, deleted = [] }) {
  const gone = (path) => deleted.includes(path) || !exists(path);
  const fullCheck = changed.filter(
    (path) => !isContentPath(path) || (CONTENT_FILE.test(path) && gone(path)),
  );
  const present = changed.filter(exists);
  const content = present.filter((path) => CONTENT_FILE.test(path));
  return {
    fullCheck,
    formatFiles: present,
    testFiles: [...ALWAYS_TESTED, ...content],
    skipPortalTests: !content.some((path) => path.startsWith(PORTAL)),
  };
}

// Every path that differs from where this branch left main, in its commits, the index or the
// working tree, plus new files; and which of them were deleted. Changes that reached main later
// don't count.
export function changedPaths(cwd) {
  const git = (...args) =>
    execFileSync("git", args, { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
  const list = (output) => output.split("\0").filter(Boolean);
  const base = ["origin/main", "main"].find((ref) => {
    try {
      git("rev-parse", "--verify", "--quiet", `${ref}^{commit}`);
      return true;
    } catch {
      return false;
    }
  });
  if (!base) throw new Error("found neither origin/main nor main to compare with");
  const fork = git("merge-base", "HEAD", base).trim();
  // Commits, index and working tree each count, so a change that was committed or staged and
  // then undone on disk is still listed.
  const diff = (...options) =>
    [[fork, "HEAD"], ["--cached", fork], [fork]].flatMap((range) =>
      list(git("diff", "--name-only", "--no-renames", "-z", ...options, ...range)),
    );
  const untracked = list(git("ls-files", "--others", "--exclude-standard", "--full-name", "-z"));
  return {
    paths: [...new Set([...diff(), ...untracked])].sort(),
    deleted: [...new Set(diff("--diff-filter=D"))].sort(),
  };
}

const say = (line) => process.stdout.write(`${line}\n`);

function runTool(root, command, args) {
  const result = spawnSync(command, args, { cwd: root, stdio: "inherit" });
  if (result.error)
    console.error(`check:content couldn't start ${command}: ${result.error.message}`);
  return result.status === 0;
}

export function main(root = ROOT, run = (command, args) => runTool(root, command, args)) {
  let changes;
  try {
    changes = changedPaths(root);
  } catch (error) {
    console.error(`check:content can't tell what changed (${error.message.trim()}).`);
    console.error(`Run the full check instead: ${FULL_CHECK}`);
    return 1;
  }
  const { paths, deleted } = changes;
  if (paths.length === 0) {
    say("Nothing changed compared with main.");
    return 0;
  }

  const exists = (path) => existsSync(join(root, path));
  const plan = planCheck(paths, { exists, deleted });
  if (plan.fullCheck.length > 0) {
    console.error("check:content can't check these. They need the full check:");
    for (const path of plan.fullCheck) {
      console.error(`  ${path}${isContentPath(path) ? " (deleted)" : ""}`);
    }
    console.error(`Run: ${FULL_CHECK}`);
    return 1;
  }

  // Called directly: through npx, npm would take flags such as --check for its own settings.
  const bin = (name) => join(root, "node_modules", ".bin", name);
  if (!existsSync(bin("vitest")) || !existsSync(bin("prettier"))) {
    console.error("check:content needs the project's tools. Install them first: npm ci");
    return 1;
  }

  say(`Content-only change (${paths.length} files): ${paths.join(", ")}`);
  const prettier = ["--check", "--ignore-unknown", "--no-error-on-unmatched-pattern"];
  const portal = plan.skipPortalTests ? ["--exclude", `${PORTAL}**`] : [];
  const steps = [
    ["lint", "npm", ["run", "--silent", "lint"]],
    ...(plan.formatFiles.length > 0
      ? [["format", bin("prettier"), [...prettier, ...plan.formatFiles]]]
      : []),
    ["tests", bin("vitest"), ["related", "--run", ...portal, ...plan.testFiles]],
    ["dead code", "npm", ["run", "--silent", "deadcode"]],
    ["build", "npm", ["run", "--silent", "build"]],
  ];
  const failed = [];
  for (const [name, command, args] of steps) {
    if (!run(command, args)) failed.push(name);
  }

  if (failed.length > 0) {
    console.error(`check:content failed: ${failed.join(", ")}. See the output above for why.`);
    return 1;
  }
  say("check:content passed. CI runs the full check on the pull request.");
  return 0;
}

const script = fileURLToPath(import.meta.url);
if (process.argv[1] && realpathSync(process.argv[1]) === realpathSync(script)) {
  process.exitCode = main();
}
