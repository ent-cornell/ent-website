// npm run db:brothers-page -- [--dry-run] [--data <file>]: brings the static Brothers page
// (src/components/BrothersData.js) into the portal in DATABASE_URL once, so /brothers can show
// the portal's public feed (GET /public/people) with the same people on it.
//
// Each visible entry (no `hidden: true`) is matched to one live person: by email, then by the
// NetID in a cornell.edu email, then by the exact name. A current member (active, new member or
// away, not hidden) who has made no choice about their card yet then gets:
//   showOnSite                                      (the page shows them today)
//   showEmailOnSite, only when their portal email is the one the page shows
//   photoFocus                                      (from style.objectPosition "center 35%")
//   siteRole and siteRoleOrder                      (e-board entries: the role, the list order)
//   siteNote                                        (an entry's `extra`, such as "Currently Away")
//   siteOrder                                       (the entry's place in its class, from 1)
//   photo                                           (the page's image, only when they have none)
//   an approval by "brothers page", only when the card the portal would show has the page's
//   name, class, year, majors, minors, involvement, hobbies and photo; otherwise the card waits
//   for an admin in Admin, entcornell.com.
// It is a one-time import: anyone an earlier run brought in, or with any card choice already
// (shown, email, photo position, role, note, class order, approval), is left as they are, so a second run never
// undoes a member's or an admin's later choice. The one thing a later run does to someone an
// earlier run brought in: when their card is still approved by "brothers page" but its name,
// class, photo or shown email no longer matches the page, or they match no entry on it any
// more, it takes that approval off, since the API that served before migration 0011 let members
// edit a card without losing it. Text a member may change without review through the API (year, majors,
// minors, involvement, hobbies) keeps the approval, as it does there. --dry-run writes nothing.
// It prints counts and the names of the entries it could not match, left unapproved, left
// without their email or skipped as not current members: those names come from the public file,
// never from the database. --data reads another file of the same shape (the tests use one with
// made-up names).
import { dirname, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { SITE_PERSON_STATUSES, approvalNameKey, isSitePhoto } from "../lib/schema.js";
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
    (group?.members ?? [])
      .filter((entry) => entry && !entry.hidden)
      .forEach((entry, index) =>
        entries.push({
          ...entry,
          role: undefined,
          className: group.className ?? "",
          siteOrder: index + 1,
        }),
      );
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

const lower = (value) => clean(value).toLowerCase();
// "Xi Class", "xi" and "Xi  class" name the same class, as the page's headings do.
const classKey = (value) =>
  lower(value)
    .replace(/\s+/g, " ")
    .replace(/ class$/, "");

// Whether the person has made any choice about their card, or an admin has for them.
function hasCardChoice(person) {
  return Boolean(
    person.showOnSite ||
    person.showEmailOnSite ||
    person.siteApprovedAt ||
    clean(person.siteRole) ||
    clean(person.siteNote) ||
    person.photoFocus != null ||
    person.siteRoleOrder != null ||
    person.siteOrder != null,
  );
}

// A page or portal value as the card shows it: runs of spaces don't count, and neither does the
// page's "N/A" for an empty field.
const shown = (value) => {
  const text = clean(value).replace(/\s+/g, " ");
  return /^(n\/?a|none|-+)$/i.test(text) ? "" : text;
};

// Whether the card's text the portal would show differs from what an entry shows today.
function differs(entry, person) {
  const same = (a, b) => shown(a) === shown(b);
  const year = person.gradYear == null ? "" : String(person.gradYear);
  return (
    !same(entry.name, person.name) ||
    (entry.className !== undefined && classKey(entry.className) !== classKey(person.pledgeClass)) ||
    !same(entry.year, year) ||
    !same(entry.major, person.majors) ||
    !same(entry.minors, person.minors) ||
    !same(entry.involvement, person.involvement) ||
    !same(entry.hobbies, person.hobbies)
  );
}

// What a person's entries (e-board first) ask of them: the fields to write, whether the email
// may show, and whether the portal's card is the page's.
function plan(person, entries) {
  const patch = { showOnSite: true };
  const first = entries[0];
  const focus = entries.map((entry) => focusOf(entry.style)).find((value) => value !== null);
  if (focus !== undefined) patch.photoFocus = focus;
  const role = entries.find((entry) => clean(entry.role));
  if (role) {
    patch.siteRole = clean(role.role);
    patch.siteRoleOrder = role.siteRoleOrder;
  }
  const note = entries.map((entry) => clean(entry.extra)).find(Boolean);
  if (note) patch.siteNote = note.slice(0, 60);
  const place = entries.find((entry) => entry.siteOrder != null);
  if (place) patch.siteOrder = Math.min(place.siteOrder, 999);
  if (!person.photo && isSitePhoto(first.image)) patch.photo = first.image;
  const emails = entries.map((entry) => lower(entry.email)).filter(Boolean);
  const emailMatches = emails.length > 0 && emails.every((email) => email === lower(person.email));
  if (emailMatches) patch.showEmailOnSite = true;
  const same = matchesPage(person, entries, patch.photo);
  if (same) patch.siteApproved = true;
  return { patch, emailDiffers: emails.length > 0 && !emailMatches, same };
}

// Whether the card the portal would show is the page's. An e-board member's two entries can
// show different photos or text (an e-board and a class card). The portal's one card is fine
// when its text is one entry's and its photo one entry's, not necessarily the same one: the
// page already shows both. Its class has to be the one the page lists them under (classShown).
function matchesPage(person, entries, photoToSet) {
  const photo = clean(photoToSet ?? person.photo);
  const photoShown = entries.some((entry) => clean(entry.image) === photo);
  return (
    photoShown && classShown(person, entries) && entries.some((entry) => !differs(entry, person))
  );
}

// Whether the person's pledge class is the one the page lists them under. An e-board entry names
// no class, so an e-board member's class is checked against their class entry, never skipped.
function classShown(person, entries) {
  const listed = entries.filter((entry) => entry.className !== undefined);
  return (
    listed.length === 0 ||
    listed.some((entry) => classKey(entry.className) === classKey(person.pledgeClass))
  );
}

// A card an earlier run approved whose name, class, photo or shown email has changed since
// without the approval going away. The API from before migration 0011 serves until the new code
// is deployed and knows nothing of approvals, so a member's edit through it keeps one. Only what
// the API itself sends back to an admin counts (personNeedsApproval in lib/store/records.js):
// a change to the text it lets members edit without review (year, majors, minors, involvement,
// hobbies) keeps the approval here too, and so does a change of letter case or spacing in the
// name. An e-board member's class is their class entry's (classShown), and an email the card
// shows is fine only as the import itself would show it (plan): every entry shows that address.
function approvalStale(person, entries) {
  if (person.siteApprovedBy !== ACTOR || !person.siteApprovedAt) return false;
  const photo = clean(person.photo);
  const named = entries.some(
    (entry) => approvalNameKey(entry.name) === approvalNameKey(person.name),
  );
  const pictured = entries.some((entry) => clean(entry.image) === photo);
  const emails = entries.map((entry) => lower(entry.email)).filter(Boolean);
  const emailShown =
    !person.showEmailOnSite ||
    !clean(person.email) ||
    (emails.length > 0 && emails.every((email) => email === lower(person.email)));
  return !named || !classShown(person, entries) || !pictured || !emailShown;
}

// The people earlier runs brought in, from the audit log's brothers-page entries.
async function broughtIn(store) {
  const ids = new Set();
  let beforeId;
  for (;;) {
    const page = await store.audit.list({ limit: 1000, beforeId });
    for (const entry of page) {
      if (entry.action === "brothers-page")
        for (const id of entry.details?.people ?? []) ids.add(id);
    }
    if (page.length < 1000) return ids;
    beforeId = page.at(-1).id;
  }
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
    const earlier = await broughtIn(store);
    // Each matched person with their entries: an e-board member is also in their pledge class,
    // and the e-board entry comes first, so its role and photo position win.
    const found = new Map();
    const unmatched = [];
    for (const entry of entries) {
      const person = match(entry);
      if (!person) {
        unmatched.push(clean(entry.name) || "(no name)");
        continue;
      }
      const seen = found.get(person.id) ?? { person, entries: [] };
      seen.entries.push(entry);
      found.set(person.id, seen);
    }
    const nameOf = (list) => clean(list[0].name) || "(no name)";
    const changed = [];
    const left = [];
    const notCurrent = [];
    const waiting = [];
    const emailOff = [];
    let approved = 0;
    const unapproved = [];
    const unapprovedNames = [];
    for (const { person, entries: own } of found.values()) {
      if (earlier.has(person.id) && approvalStale(person, own)) {
        unapproved.push(person.id);
        unapprovedNames.push(nameOf(own));
        if (!dryRun) {
          const off = validateRecord(
            "people",
            { siteApproved: false },
            { mode: "patch", isAdmin: true },
          );
          await store.update("people", person.id, off, { actor: ACTOR });
        }
      }
      if (earlier.has(person.id) || hasCardChoice(person)) {
        left.push(person.id);
        continue;
      }
      if (person.hidden || !SITE_PERSON_STATUSES.includes(person.status)) {
        notCurrent.push(nameOf(own));
        continue;
      }
      const { patch, emailDiffers, same } = plan(person, own);
      if (emailDiffers) emailOff.push(nameOf(own));
      if (same) approved += 1;
      else waiting.push(nameOf(own));
      const values = validateRecord("people", patch, { mode: "patch", isAdmin: true });
      if (!dryRun) await store.update("people", person.id, values, { actor: ACTOR });
      changed.push(person.id);
    }
    // Someone an earlier run brought in who now matches no entry (a new email and name through
    // that older API, say) can't be checked against the page, so their "brothers page"
    // approval comes off too. Their names would come from the database, so only a count prints.
    const byId = new Map(people.map((person) => [person.id, person]));
    const gone = [];
    for (const id of earlier) {
      const person = byId.get(id);
      if (found.has(id) || !person) continue;
      if (person.siteApprovedBy !== ACTOR || !person.siteApprovedAt) continue;
      gone.push(id);
      if (!dryRun) {
        const off = validateRecord(
          "people",
          { siteApproved: false },
          { mode: "patch", isAdmin: true },
        );
        await store.update("people", id, off, { actor: ACTOR });
      }
    }
    const counts = {
      entries: entries.length,
      matched: found.size,
      changed: changed.length,
      approved,
      waiting: waiting.length,
      emailOff: emailOff.length,
      notCurrent: notCurrent.length,
      left: left.length,
      unapproved: unapproved.length,
      unapprovedGone: gone.length,
      unmatched: unmatched.length,
    };
    if (!dryRun) {
      await store.audit.append({
        actor: ACTOR,
        action: "brothers-page",
        details: { ...counts, people: changed, unapprovedPeople: [...unapproved, ...gone] },
      });
    }
    const list = (label, names) => {
      out(`  ${label}: ${names.length}`);
      for (const name of names) out(`    ${name}`);
    };
    out(`  entries on the page: ${counts.entries}`);
    out(`  people matched: ${counts.matched}`);
    out(`  ${dryRun ? "would change" : "changed"}: ${counts.changed}`);
    out(`  approved: ${counts.approved}`);
    list("waiting for an admin (the portal differs from the page)", waiting);
    list("email left off (the portal's email is not the page's)", emailOff);
    list("not current members, left off", notCurrent);
    out(`  left as they are (brought in before, or chose already): ${counts.left}`);
    list(
      `approval ${dryRun ? "to take off" : "taken off"} (changed since the import)`,
      unapprovedNames,
    );
    out(
      `  approval ${dryRun ? "to take off" : "taken off"} (no longer matches an entry): ${gone.length}`,
    );
    list("not matched", unmatched);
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
