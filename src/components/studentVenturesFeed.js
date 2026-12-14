// The ventures shown on entcornell.com, from the portal's public feed
// (GET /api/portal/public/ventures, see portal-api/lib/handlers/public.js). Only a venture's
// founders or an admin can change a portal venture or show it, and names are unique, so the feed
// is the public list. StudentVenturesData.js is the fallback, shown while the feed loads and
// whenever it can't be read or is empty. The page loads this file only when it opens.
import { VENTURE_STATUSES, ventureNameKey } from "../../portal-api/lib/schema.js";
import { safeImage, safeLink } from "./ventureLinks";

const FEED = "/api/portal/public/ventures";

const text = (value) => (typeof value === "string" && value.trim() ? value.trim() : undefined);
const texts = (value) => (Array.isArray(value) ? value.map(text).filter(Boolean) : []);
const year = (value) => (Number.isInteger(value) ? value : undefined);
const status = (value) => VENTURE_STATUSES.find((option) => option.value === value)?.value;

// A feed venture in the shape of a StudentVenturesData.js entry, with only safe links and images.
function fromFeed(venture) {
  const founders = [...texts(venture.founders), text(venture.otherFounders)].filter(Boolean);
  const sectors = texts(venture.sectors);
  const programs = texts(venture.programs);
  return {
    title: text(venture.name),
    tagline: text(venture.tagline),
    desc: text(venture.description),
    img: safeImage(venture.logoUrl),
    link: [venture.website, venture.instagram, venture.linkedin].map(safeLink).find(Boolean),
    founder: founders.length ? founders.join(" & ") : undefined,
    sectors: sectors.length ? sectors : undefined,
    // What the page's filters and sort read.
    status: status(venture.status),
    foundedYear: year(venture.foundedYear),
    programs: programs.length ? programs : undefined,
    hiring: venture.hiring === true || undefined,
  };
}

/**
 * The feed's ventures as the page shows them, and nothing from the static list but its order:
 * ventures whose name matches a static entry (by ventureNameKey, so "Tennis B&B" matches
 * "TennisB&B") come in that file's order, the rest after them in the feed's order. Entries that
 * are not objects, have no name, or repeat a name are dropped.
 */
export function feedVentures(staticVentures, feed) {
  const place = new Map();
  staticVentures.forEach((venture, index) => {
    const key = ventureNameKey(venture.title);
    if (key && !place.has(key)) place.set(key, index);
  });
  const seen = new Set();
  const ventures = [];
  for (const item of feed) {
    if (!item || typeof item !== "object") continue;
    const venture = fromFeed(item);
    const key = venture.title ? ventureNameKey(venture.title) : "";
    if (!key || seen.has(key)) continue;
    seen.add(key);
    ventures.push({ venture, rank: place.get(key) ?? staticVentures.length });
  }
  // Array sort is stable, so the ventures the static list doesn't name keep the feed's order.
  return ventures.sort((a, b) => a.rank - b.rank).map(({ venture }) => venture);
}

/**
 * The feed's ventures, or null when the feed can't be read, answers something unexpected or
 * lists none: the page then keeps the static list.
 */
export async function loadVentures(staticVentures) {
  try {
    const response = await fetch(FEED, {
      credentials: "omit",
      headers: { Accept: "application/json" },
    });
    if (!response.ok) return null;
    const { ventures } = (await response.json()) ?? {};
    if (!Array.isArray(ventures)) return null;
    const shown = feedVentures(staticVentures, ventures);
    return shown.length ? shown : null;
  } catch {
    return null;
  }
}
