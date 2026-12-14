// npm run db:brothers-page -- [--dry-run] [--data <file>]: brings the static Brothers page
// (src/components/BrothersData.js) into the portal in DATABASE_URL, so /brothers can show the
// portal's public feed (GET /public/people) with the same people on it.
//
// Each visible entry (no `hidden: true`) is matched to one live person: by email, then by the
// NetID in a cornell.edu email, then by the exact name. The person then gets:
//   showOnSite and an approval by "brothers page"   (the page shows them today)
//   showEmailOnSite                                 (the page shows their email today)
//   photoFocus                                      (from style.objectPosition "center 35%")
//   siteRole and siteRoleOrder                      (e-board entries: the role, the list order)
//   photo                                           (the page's image, only when they have none)
// Only what differs is written, so a second run changes nothing. --dry-run writes nothing.
// It prints counts and the names of the entries it could not match: those come from the public
// file, never from the database. --data reads another file of the same shape (the tests use one
// with made-up names).
import { dirname, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { isSitePhoto } from "../lib/schema.js";
import { createStore } from "../lib/store/index.js";
import { resolveConnectionString } from "../lib/store/pool.js";
import { validateRecord } from "../lib/validate.js";
import { describeTarget, out, reportError, resolveUserPath } from "./cli.js";

const ACTOR = "brothers page";
const HERE = dirname(fileURLToPath(import.meta.url));
const DEFAULT_DATA = resolve(HERE, "../../src/components/BrothersData.js");

function parseArgs(argv) {
  const options = { dryRun: false, data: DEFAULT_DATA };
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === "--dry-run") options.dryRun = true;
    else if (arg === "--data" && argv[index + 1]) options.data = resolveUserPath(argv[++index]);
    else throw new Error("Usage: npm run db:brothers-page -- [--dry-run] [--data <file>]");
  }
  return options;
}

const clean = (value) => (typeof value === "string" ? value.trim() : "");

// "center 35%" → 35; anything without a vertical percentage from 0 to 100 → null.
function focusOf(style) {
  const match = /(\d+(?:\.\d+)?)%?\s*$/.exec(clean(style?.objectPosition));
  if (!match) return null;
  const value = Math.round(Number(match[1]));
  return value >= 0 && value <= 100 ? value : null;
}

// The page's visible entries, e-board first, each with its role and order when it has them.
function entriesOf({ eboard = [], brotherhood = [] }) {
  const entries = [];
  eboard
    .filter((entry) => entry && !entry.hidden)
    .forEach((entry, index) => entries.push({ ...entry, siteRoleOrder: index + 1 }));
  for (const group of brotherhood) {
    for (const entry of group?.members ?? []) {
      if (entry && !entry.hidden) entries.push({ ...entry, role: undefined });
    }
  }
  return entries;
}

// The one live person an entry names, or null: by email, then NetID, then exact name. A value
// two people share matches nobody.
function matcher(people) {
  const index = (key) => {
    const found = new Map();
    for (const person of people) {
      const value = key(person);
      if (!value) continue;
      found.set(value, found.has(value) ? null : person);
    }
    return found;
  };
  const byEmail = index((person) => clean(person.email).toLowerCase());
  const byNetid = index((person) => clean(person.netid).toLowerCase());
  const byName = index((person) => clean(person.name));
  return (entry) => {
    const email = clean(entry.email).toLowerCase();
    const netid = /^([a-z0-9]+)@cornell\.edu$/.exec(email)?.[1];
    return (
      (email && byEmail.get(email)) ||
      (netid && byNetid.get(netid)) ||
      byName.get(clean(entry.name)) ||
      null
    );
  };
}

// What an entry asks of a person, before comparing with what they have.
function wanted(entry, person) {
  const patch = { showOnSite: true };
  if (clean(entry.email)) patch.showEmailOnSite = true;
  const focus = focusOf(entry.style);
  if (focus !== null) patch.photoFocus = focus;
  if (clean(entry.role)) {
    patch.siteRole = clean(entry.role);
    patch.siteRoleOrder = entry.siteRoleOrder;
  }
  if (!person.photo && isSitePhoto(entry.image)) patch.photo = entry.image;
  return patch;
}

// The fields of `patch` that change `person`, with the approval when they have none.
function changes(person, patch) {
  const changed = Object.fromEntries(
    Object.entries(patch).filter(([key, value]) => (person[key] ?? null) !== value),
  );
  if (!person.siteApprovedAt) changed.siteApproved = true;
  return changed;
}

async function run({ dryRun, data }) {
  const page = await import(pathToFileURL(data).href);
  const entries = entriesOf(page);
  const url = resolveConnectionString();
  out(`${dryRun ? "Checking" : "Updating"} ${describeTarget(url)} from the Brothers page`);
  const store = createStore({ connectionString: url });
  try {
    const people = await store.list("people");
    const match = matcher(people);
    // One patch per person: an e-board member is also in their pledge class, and the e-board
    // entry comes first, so its role and photo position win.
    const patches = new Map();
    const unmatched = [];
    for (const entry of entries) {
      const person = match(entry);
      if (!person) {
        unmatched.push(clean(entry.name) || "(no name)");
        continue;
      }
      const patch = wanted(entry, person);
      patches.set(person.id, { person, patch: { ...patch, ...patches.get(person.id)?.patch } });
    }
    let updated = 0;
    for (const { person, patch } of patches.values()) {
      const body = changes(person, patch);
      if (Object.keys(body).length === 0) continue;
      const values = validateRecord("people", body, { mode: "patch", isAdmin: true });
      if (!dryRun) await store.update("people", person.id, values, { actor: ACTOR });
      updated += 1;
    }
    const counts = {
      entries: entries.length,
      matched: patches.size,
      changed: updated,
      unchanged: patches.size - updated,
      unmatched: unmatched.length,
    };
    if (!dryRun)
      await store.audit.append({ actor: ACTOR, action: "brothers-page", details: counts });
    out(`  entries on the page: ${counts.entries}`);
    out(`  people matched: ${counts.matched}`);
    out(`  ${dryRun ? "would change" : "changed"}: ${counts.changed}`);
    out(`  already up to date: ${counts.unchanged}`);
    out(`  not matched: ${counts.unmatched}`);
    for (const name of unmatched) out(`    ${name}`);
    if (dryRun) out("Dry run: nothing was written.");
    return counts;
  } finally {
    await store.close();
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    await run(parseArgs(process.argv.slice(2)));
  } catch (error) {
    reportError(error);
  }
}
