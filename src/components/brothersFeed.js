// The brothers shown on entcornell.com/brothers, from the portal's public feed
// (GET /api/portal/public/people, see portal-api/lib/handlers/public.js): current members who
// chose to show their card and an admin approved. BrothersData.js is the fallback, shown
// whenever the feed can't be read in time or lists nobody. The page loads this file only when it
// opens.
import { GREEK_LETTERS, ID_PREFIX, classIndex, isSitePhoto } from "../../portal-api/lib/schema.js";

const FEED = "/api/portal/public/people";
// How long the page waits for the feed before it shows the static list.
const WAIT_MS = 8000;
// A card with no photo shows the club's emblem.
const NO_PHOTO = "/emblem.svg";
// The heading for people the feed lists without a pledge class.
const NO_CLASS = "More brothers";

// The feed's uploaded photos: GET /api/portal/public/people/<person id>/photo.
const PUBLIC_PHOTO = new RegExp(
  `^/api/portal/public/people/${ID_PREFIX.people}_[a-z0-9]{10}/photo$`,
);
// A plain address, as the API stores one, so a mailto: link can't carry anything else.
const EMAIL = /^[a-z0-9._+'-]+@[a-z0-9-]+(\.[a-z0-9-]+)+$/i;

const text = (value) => (typeof value === "string" && value.trim() ? value.trim() : undefined);
const order = (value) => (Number.isInteger(value) ? value : Number.MAX_SAFE_INTEGER);

/** A site image or a photo the feed serves, or undefined. */
export function safePhoto(value) {
  return isSitePhoto(value) || (typeof value === "string" && PUBLIC_PHOTO.test(value))
    ? value
    : undefined;
}

// A feed person in the shape of a BrothersData.js entry.
function fromFeed(person) {
  const email = text(person.email);
  const focus = Number.isInteger(person.photoFocus) ? person.photoFocus : null;
  return {
    id: text(person.id),
    role: text(person.siteRole),
    roleOrder: order(person.siteRoleOrder),
    classOrder: order(person.siteOrder),
    extra: text(person.siteNote),
    name: text(person.name),
    email: email && EMAIL.test(email) ? email : undefined,
    year: Number.isInteger(person.gradYear) ? String(person.gradYear) : undefined,
    major: text(person.majors),
    minors: text(person.minors),
    involvement: text(person.involvement),
    hobbies: text(person.hobbies),
    image: safePhoto(person.photoUrl) ?? NO_PHOTO,
    style:
      focus !== null && focus >= 0 && focus <= 100
        ? { objectPosition: `center ${focus}%` }
        : undefined,
    pledgeClass: text(person.pledgeClass),
  };
}

const byName = (a, b) =>
  a.name.localeCompare(b.name, "en", { sensitivity: "base" }) ||
  String(a.id ?? "").localeCompare(String(b.id ?? ""));

// Within a class: the card's class order (siteOrder) first, then cards without one, by name.
const inClass = (a, b) => a.classOrder - b.classOrder || byName(a, b);

// "Xi" is shown as "Xi Class", the way the page names its classes (also the Account page's
// preview). Greek letters are written as the page writes them whatever their letter case
// ("kappa" is "Kappa Class"), and runs of spaces count as one, so however the portal spells a
// class, its people share one heading.
export function classTitle(name) {
  const given = String(name ?? "")
    .trim()
    .replace(/\s+/g, " ");
  const base = given.replace(/(?:^| )class$/i, "");
  if (!base) return given;
  const letters = base
    .split(" ")
    .map((word) => GREEK_LETTERS.find((letter) => letter.toLowerCase() === word.toLowerCase()));
  return `${letters.every(Boolean) ? letters.join(" ") : base} Class`;
}

// Oldest class first, as the page lists them (classIndex: Theta before Iota), then names that
// aren't Greek letters, then people with no class.
function classRank(name) {
  if (!name) return [2, 0, ""];
  const index = classIndex(name);
  return index >= 0 ? [0, index, ""] : [1, 0, name.toLowerCase()];
}

function compareClasses(a, b) {
  const [ra, rb] = [classRank(a), classRank(b)];
  return ra[0] - rb[0] || ra[1] - rb[1] || ra[2].localeCompare(rb[2]);
}

/**
 * The feed's people as the page shows them: { eboard, brotherhood } like BrothersData.js. The
 * e-board is everyone with a role, by its order then name; every person is also in their pledge
 * class, by their class order then name. A card's note (siteNote) is its `extra` line. Entries that are not objects, have no name, or repeat an id are dropped.
 */
export function feedBrothers(feed) {
  const seen = new Set();
  const people = [];
  for (const item of feed) {
    if (!item || typeof item !== "object") continue;
    const person = fromFeed(item);
    if (!person.name || (person.id && seen.has(person.id))) continue;
    if (person.id) seen.add(person.id);
    people.push(person);
  }
  const eboard = people
    .filter((person) => person.role)
    .sort((a, b) => a.roleOrder - b.roleOrder || byName(a, b));
  const classes = new Map();
  for (const person of [...people].sort(inClass)) {
    const title = person.pledgeClass ? classTitle(person.pledgeClass) : "";
    const group = classes.get(title.toLowerCase()) ?? { title, members: [] };
    group.members.push(person);
    classes.set(title.toLowerCase(), group);
  }
  const brotherhood = [...classes.values()]
    .sort((a, b) => compareClasses(a.title, b.title))
    .map(({ title, members }) => ({
      className: title || NO_CLASS,
      // Only a heading: a brother's own page names no class for them (findBrother).
      ...(title ? {} : { noClass: true }),
      members,
    }));
  return { eboard, brotherhood };
}

/**
 * The feed's brothers, or null when the feed can't be read, answers something unexpected or
 * lists nobody: the page then keeps the static list.
 */
export async function loadBrothers() {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), WAIT_MS);
  try {
    const response = await fetch(FEED, {
      credentials: "omit",
      headers: { Accept: "application/json" },
      signal: controller.signal,
    });
    if (!response.ok) return null;
    const { people } = (await response.json()) ?? {};
    if (!Array.isArray(people)) return null;
    const shown = feedBrothers(people);
    return shown.brotherhood.length ? shown : null;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}
