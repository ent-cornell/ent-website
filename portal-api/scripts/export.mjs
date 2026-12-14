// npm run db:export -- <out.json>: writes every record, deleted ones included, from
// DATABASE_URL (by default the local container) to a file only you can read. The file holds
// member data, so it is refused anywhere inside a git working tree: the repo is public.
import { chmod, realpath, stat, writeFile } from "node:fs/promises";
import { basename, dirname, join, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { createStore } from "../lib/store/index.js";
import { resolveConnectionString } from "../lib/store/pool.js";
import { describeTarget, out, printCounts, reportError, resolveUserPath } from "./cli.js";

const REPO_ROOT = fileURLToPath(new URL("../../", import.meta.url));

function isInside(path, folder) {
  const rest = relative(folder, path);
  return rest === "" || (!rest.startsWith(`..${sep}`) && rest !== ".." && !rest.startsWith(sep));
}

async function exists(path) {
  return stat(path).then(
    () => true,
    () => false,
  );
}

// Resolves symlinks first, then refuses this repo and any folder with a .git above it.
async function safeOutputPath(file) {
  const requested = resolveUserPath(file);
  const folder = await realpath(dirname(requested)).catch(() => {
    throw new Error(`The folder ${dirname(requested)} does not exist`);
  });
  const target = await realpath(requested).catch(() => join(folder, basename(requested)));
  if (isInside(target, await realpath(REPO_ROOT))) {
    throw new Error(
      "Refusing to write member data inside the repository; pick a folder outside it",
    );
  }
  for (let dir = dirname(target); ; dir = dirname(dir)) {
    if (await exists(join(dir, ".git"))) {
      throw new Error(`Refusing to write member data inside the git working tree at ${dir}`);
    }
    if (dirname(dir) === dir) break;
  }
  return target;
}

async function main(file) {
  const target = await safeOutputPath(file);
  const url = resolveConnectionString();
  out(`Exporting ${describeTarget(url)}`);
  const store = createStore({ connectionString: url });
  try {
    const data = await store.exportAll();
    await writeFile(target, `${JSON.stringify(data, null, 2)}\n`, { mode: 0o600 });
    // mode only applies to a new file; an overwritten one keeps its old permissions.
    await chmod(target, 0o600);
    out(`Wrote ${target}`);
    printCounts(data.collections, ({ length }) => `${length} record${length === 1 ? "" : "s"}`);
  } finally {
    await store.close();
  }
}

const [file] = process.argv.slice(2);
if (file) {
  await main(file).catch(reportError);
} else {
  reportError(new Error("Usage: npm run db:export -- <out.json> (a path outside the repo)"));
}
