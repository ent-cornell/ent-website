// What /brothers and each brother's own page (/brothers/<name>, BrotherProfile.jsx) show: the
// portal's public feed (brothersFeed.js), or the static list (BrothersData.js) when the feed
// can't be read in time or lists nobody. Both load only when one of these pages opens, so
// neither adds to the download of every other page.
import { useEffect, useState } from "react";

// What a card with no photo shows (brothersFeed.js, the Profile page's preview): the club's
// emblem, shown whole instead of cropped to fill the box like a photo.
export const EMBLEM = "/emblem.svg";

/**
 * The line under a name on /brothers: "Hotel Administration '30", the major alone, "Class of
 * 2030" with no major, or nothing.
 */
export function cardLine(major, year) {
  const [subject, grad] = [String(major ?? "").trim(), String(year ?? "").trim()];
  if (!subject) return grad ? `Class of ${grad}` : "";
  // A no-break space keeps the year with the last word of the major.
  return /^\d{4}$/.test(grad) ? `${subject}\u00a0'${grad.slice(2)}` : subject;
}

/**
 * A brother's address on the site: their name in lowercase ASCII letters and digits joined by
 * hyphens, so "Abe Zinn-Lippard" is /brothers/abe-zinn-lippard. Accents are dropped first.
 */
export function brotherSlug(name) {
  return String(name ?? "")
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

// Leaves out the entries the static list hides (`hidden: true`) and gives everyone else a
// `slug`, the same on their e-board card and in their class. The feed knows a person by id and
// the static list by name. Two different people whose names make the same slug get -2, -3 in the
// order the page lists them; a name with no letters or digits to use takes the person's id.
function withLinks({ eboard, brotherhood }) {
  const owner = new Map();
  const slugs = new Map();
  const link = (person) => {
    const key = person.id ?? `name:${person.name}`;
    if (!slugs.has(key)) {
      const base = brotherSlug(person.name) || brotherSlug(person.id) || "brother";
      let slug = base;
      for (let n = 2; owner.has(slug); n += 1) slug = `${base}-${n}`;
      owner.set(slug, key);
      slugs.set(key, slug);
    }
    return { ...person, slug: slugs.get(key) };
  };
  const shown = (people) => people.filter((person) => !person.hidden);
  const classes = brotherhood.map((group) => ({
    ...group,
    members: shown(group.members).map(link),
  }));
  return { eboard: shown(eboard).map(link), brotherhood: classes };
}

// The last list the feed gave in this tab. The next visit to either page shows it at once while
// the feed is read again, so going from the grid to a brother's page and back shows no
// "Loading" in between. The static list is never kept: it shows only once the feed has failed.
let lastFromFeed = null;

/** Forgets the kept list, so each test starts from a first visit. */
export function forgetBrothersPage() {
  lastFromFeed = null;
}

/** The brothers to show, or { failed: true } when the site's own files can't load. */
function loadBrothersPage() {
  return (
    import("./brothersFeed")
      .then(({ loadBrothers }) => loadBrothers())
      .catch(() => null)
      .then((shown) => {
        if (!shown) return import("./BrothersData").then(withLinks);
        lastFromFeed = withLinks(shown);
        return lastFromFeed;
      })
      // The static list can't load either only when the site's own files can't: offline, or a
      // tab opened before a deploy that renamed them. A reload fetches them again.
      .catch(() => ({ eboard: [], brotherhood: [], failed: true }))
  );
}

/**
 * The brothers once they load, null while they do (or the feed's last list in this tab, until
 * the feed answers again). Nothing shows from the static list while the feed loads, so a member
 * who turned their card off is never shown on the way.
 */
export function useBrothersPage() {
  const [page, setPage] = useState(lastFromFeed);
  useEffect(() => {
    let live = true;
    loadBrothersPage().then((shown) => live && setPage(shown));
    return () => {
      live = false;
    };
  }, []);
  return page;
}

const given = (person) =>
  Object.fromEntries(Object.entries(person ?? {}).filter(([, value]) => value !== undefined));

/**
 * The brother a slug names, with the class the page lists them in (`className`, none for the
 * feed's people without a pledge class), or null. An e-board member is on the board and in their
 * class: their board entry's values come first.
 */
export function findBrother(page, slug) {
  const wanted = String(slug ?? "").toLowerCase();
  const board = page.eboard.find((person) => person.slug === wanted);
  for (const group of page.brotherhood) {
    const member = group.members.find((person) => person.slug === wanted);
    if (member) {
      const className = group.noClass ? undefined : group.className;
      return { ...given(member), ...given(board), className };
    }
  }
  return board ? given(board) : null;
}
