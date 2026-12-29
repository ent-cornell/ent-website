// What /brothers and each brother's own page (/brothers/<name>, BrotherProfile.jsx) show: the
// portal's public feed (brothersFeed.js), or the static list (BrothersData.js) when the feed
// can't be read in time or lists nobody. Both load only when one of these pages opens, so
// neither adds to the download of every other page. The static list also has the headshot a card
// shows when its own photo doesn't load.
import { useEffect, useMemo, useState } from "react";
import { EMBLEM } from "../shared/brotherText";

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
        // The headshots standInFor needs. They load now, not when a photo fails: a page file that
        // can't load reloads the tab (reloadAfterDeploy.js), so a visitor whose connection
        // dropped would lose the page they were reading.
        import("./BrothersData").catch(() => {});
        return lastFromFeed;
      })
      // The static list can't load either only when the site's own files can't: offline, or a
      // tab opened before a deploy that renamed them. A reload fetches them again.
      .catch(() => ({ eboard: [], brotherhood: [], failed: true }))
  );
}

/**
 * What shows in place of a photo that doesn't load, such as an upload the portal no longer has:
 * the same brother's headshot on the static list, or the club's emblem when that list has none.
 */
async function standInFor({ slug, image }) {
  const known = await import("./BrothersData")
    .then((list) => findBrother(withLinks(list), slug))
    .catch(() => null);
  // The crop goes with the photo it was set for.
  return known?.image && known.image !== image
    ? { image: known.image, style: known.style }
    : { image: EMBLEM, style: undefined };
}

// Two brothers can share a photo's address, and one can have a different photo on each card.
const photoKey = ({ slug, image }) => `${slug} ${image}`;

/** The page with each photo in `standIns`, by its photoKey, replaced. */
function withStandIns(page, standIns) {
  if (!page || standIns.size === 0) return page;
  // Again for a stand-in that didn't load either: an upload, then the headshot, then the emblem.
  const swap = (person) => {
    const standIn = standIns.get(photoKey(person));
    return standIn ? swap({ ...person, ...standIn }) : person;
  };
  return {
    ...page,
    eboard: page.eboard.map(swap),
    brotherhood: page.brotherhood.map((group) => ({ ...group, members: group.members.map(swap) })),
  };
}

/**
 * [page, onPhotoError]. `page` is the brothers once they load, null while they do (or the feed's
 * last list in this tab, until the feed answers again). No card comes from the static list while
 * the feed loads, so a member who turned theirs off is never shown on the way.
 * `onPhotoError` takes the error event of a photo on the page and shows its stand-in.
 */
export function useBrothersPage() {
  const [loaded, setLoaded] = useState(lastFromFeed);
  // What shows in place of each photo that didn't load, by its photoKey.
  const [standIns, setStandIns] = useState(() => new Map());
  useEffect(() => {
    let live = true;
    loadBrothersPage().then((shown) => live && setLoaded(shown));
    return () => {
      live = false;
    };
  }, []);
  const page = useMemo(() => withStandIns(loaded, standIns), [loaded, standIns]);

  const onPhotoError = async (event) => {
    const lost = event.target.getAttribute("src");
    // The emblem is the last resort: nothing stands in for it.
    if (lost === EMBLEM) return;
    const people = [...page.eboard, ...page.brotherhood.flatMap((group) => group.members)];
    const found = await Promise.all(
      people
        .filter(({ image }) => image === lost)
        .map(async (person) => [photoKey(person), await standInFor(person)]),
    );
    setStandIns((known) => new Map([...known, ...found]));
  };
  return [page, onPhotoError];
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
