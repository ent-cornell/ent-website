// npm run db:seed -- <file.json>: imports an export-shaped file ({ "collections": { ... } })
// into DATABASE_URL (by default the local container), upserting by id in one transaction.
// Prints counts only: the file holds member data, so no record or value is ever echoed.
import { readFile } from "node:fs/promises";
import { createStore } from "../lib/store/index.js";
import { resolveConnectionString } from "../lib/store/pool.js";
import { describeTarget, out, printCounts, reportError, resolveUserPath } from "./cli.js";

const ACTOR = "db:seed";

// JSON.parse errors quote the text around the problem, which could be member data, so the
// error itself is dropped and only the file name is reported.
function parseJson(text) {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

async function readExport(path) {
  const text = await readFile(path, "utf8").catch(() => null);
  if (text === null) throw new Error(`Cannot read ${path}`);
  const data = parseJson(text);
  if (data === undefined) throw new Error(`${path} is not valid JSON`);
  if (data === null || typeof data !== "object" || typeof data.collections !== "object") {
    throw new Error(`${path} has no "collections" object (the shape db:export writes)`);
  }
  return data.collections;
}

async function main(file) {
  const collections = await readExport(resolveUserPath(file));
  const url = resolveConnectionString();
  out(`Importing into ${describeTarget(url)}`);
  const store = createStore({ connectionString: url });
  try {
    const counts = await store.importCollections(collections, { actor: ACTOR });
    await store.audit.append({ actor: ACTOR, action: "import", details: { counts } });
    printCounts(counts, ({ inserted, updated }) => `${inserted} inserted, ${updated} updated`);
  } finally {
    await store.close();
  }
}

const [file] = process.argv.slice(2);
if (file) {
  await main(file).catch(reportError);
} else {
  reportError(new Error("Usage: npm run db:seed -- <file.json>"));
}
