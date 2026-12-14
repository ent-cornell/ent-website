// The ventures members chose to show on entcornell.com, from the portal's public feed
// (GET /api/portal/public/ventures, see portal-api/lib/handlers/public.js), merged with the
// static list in StudentVenturesData.js. The page loads this file only when it opens.
import { safeImage, safeLink } from "./ventureLinks";

const FEED = "/api/portal/public/ventures";

// "Tennis B&B" and "TennisB&B" are the same venture.
const nameKey = (name) =>
  name
    .normalize("NFD")
    .replace(/[^a-z0-9]/gi, "")
    .toLowerCase();

const text = (value) => (typeof value === "string" && value.trim() ? value.trim() : undefined);
const texts = (value) => (Array.isArray(value) ? value.map(text).filter(Boolean) : []);

// A feed venture in the shape of a StudentVenturesData.js entry, with only the fields it has.
function fromFeed(venture) {
  const founders = [...texts(venture.founders), text(venture.otherFounders)].filter(Boolean);
  const sectors = texts(venture.sectors);
  return {
    title: text(venture.name),
    tagline: text(venture.tagline),
    desc: text(venture.description),
    img: safeImage(venture.logoUrl),
    link: [venture.website, venture.instagram, venture.linkedin].map(safeLink).find(Boolean),
    founder: founders.length ? founders.join(" & ") : undefined,
    sectors: sectors.length ? sectors : undefined,
  };
}

const FIELDS = ["title", "tagline", "desc", "img", "link", "founder", "sectors"];

/**
 * The static ventures, then the feed's other ventures. A feed venture with the name of a
 * static one only fills in what the static entry lacks: any member can edit a portal venture
 * without review, so the feed never replaces a static entry's name, description, link or
 * founders, and unticking "Show on entcornell.com" doesn't take a static entry off the page.
 * Only safe links and images are kept.
 */
export function mergeVentures(staticVentures, feedVentures) {
  const clean = (venture) => ({
    ...venture,
    img: safeImage(venture.img),
    link: safeLink(venture.link),
  });
  const merged = new Map(staticVentures.map((venture) => [nameKey(venture.title), clean(venture)]));
  for (const item of feedVentures) {
    if (!item || typeof item !== "object") continue;
    const venture = clean(fromFeed(item));
    if (!venture.title) continue;
    const key = nameKey(venture.title);
    const known = merged.get(key) ?? {};
    merged.set(
      key,
      Object.fromEntries(FIELDS.map((field) => [field, known[field] ?? venture[field]])),
    );
  }
  return [...merged.values()];
}

/** The merged list, or null when the feed can't be read: the page keeps the static list. */
export async function loadVentures(staticVentures) {
  try {
    const response = await fetch(FEED, {
      credentials: "omit",
      headers: { Accept: "application/json" },
    });
    if (!response.ok) return null;
    const { ventures } = (await response.json()) ?? {};
    return Array.isArray(ventures) ? mergeVentures(staticVentures, ventures) : null;
  } catch {
    return null;
  }
}
