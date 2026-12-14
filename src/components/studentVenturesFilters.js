// Search, filters and sort for /studentVentures. They live in the address as the portal's do
// (?q=, ?sector=, ?program=, ?status=, ?hiring=1, ?sort=; see portal/ventureFilters.js), so a
// filtered list can be shared as a link. The page loads this file only when it opens.
import { matchesFilters } from "./portal/ventureFilters";

// The page's usual order first: it is the default and stays out of the address.
export const PUBLIC_SORTS = [
  { id: "featured", label: "Featured" },
  { id: "recent", label: "Most recent" },
  { id: "name", label: "A to Z" },
];

const ORDER = {
  // Founded most recently first, ventures without a year last, ties in the page's order.
  recent: (a, b) => (b.foundedYear ?? -Infinity) - (a.foundedYear ?? -Infinity),
  name: (a, b) => a.title.localeCompare(b.title, "en", { sensitivity: "base" }),
};

/**
 * The ventures, as the page shows them (studentVenturesFeed.js, or StudentVenturesData.js), that
 * match the search (name, one-liner, founders) and every filter, in the chosen order.
 */
export function findStudentVentures(ventures, filters) {
  const found = ventures.filter((venture) =>
    matchesFilters(venture, filters, [venture.title, venture.tagline, venture.founder].join(" ")),
  );
  // Array sort is stable, so ties keep the page's order.
  return ORDER[filters.sort] ? found.sort(ORDER[filters.sort]) : found;
}
