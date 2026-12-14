// Search, filters and sort for the Ventures page, and the public Student Ventures page with its
// own sorts (studentVenturesFilters.js). They live in the address (?q=, ?sector=, ?program=,
// ?status=, ?hiring=1, ?sort=), so a filtered list can be shared as a link. The first sort of a
// list is the default and stays out of the address.
import {
  MAX_PROGRAM_LENGTH,
  PROGRAM_SUGGESTIONS,
  VENTURE_SECTORS,
  VENTURE_STATUSES,
} from "./ventureOptions";

export const SORTS = [
  { id: "recent", label: "Most recent" },
  { id: "added", label: "Recently added" },
  { id: "name", label: "A to Z" },
];

const fold = (text) =>
  String(text ?? "")
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase();

export const sectorsOf = (venture) => venture.sectors ?? [];

// Ventures saved before status existed were marked acquired or closed in their stage.
export function statusOf(venture) {
  if (venture.status) return venture.status;
  return ["acquired", "closed"].includes(venture.stage) ? venture.stage : null;
}

export const statusLabel = (value) =>
  VENTURE_STATUSES.find((status) => status.value === value)?.label ?? null;

// "elab" and "ELab" are written as the suggestion spells it.
export function programName(program) {
  const text = String(program ?? "").trim();
  return PROGRAM_SUGGESTIONS.find((name) => fold(name) === fold(text)) ?? text;
}

/** Every program the ventures list, once each: eLab first, then A to Z. */
export function programOptions(ventures) {
  const names = new Map();
  for (const program of ventures.flatMap((v) => v.programs ?? [])) {
    const name = programName(program);
    if (name && !names.has(fold(name))) names.set(fold(name), name);
  }
  return [...names.values()].sort((a, b) => {
    if (a === "eLab" || b === "eLab") return a === "eLab" ? -1 : 1;
    return a.localeCompare(b, "en", { sensitivity: "base" });
  });
}

export function readFilters(params, sorts = SORTS) {
  const sort = params.get("sort");
  return {
    q: params.get("q") ?? "",
    // Each sector once, so a hand-written ?sector=AI&sector=AI counts as one filter. A sector or
    // status no venture can have, as in a mistyped address, is left out.
    sectors: [...new Set(params.getAll("sector"))].filter((s) => VENTURE_SECTORS.includes(s)),
    // Trimmed, and no longer than a venture's program can be: a hand-written address can hold
    // anything.
    program: [...(params.get("program") ?? "").trim()].slice(0, MAX_PROGRAM_LENGTH).join("").trim(),
    status: statusLabel(params.get("status")) ? params.get("status") : "",
    hiring: params.get("hiring") === "1",
    sort: sorts.some((option) => option.id === sort) ? sort : sorts[0].id,
  };
}

export function filterParams({ q, sectors, program, status, hiring, sort }, sorts = SORTS) {
  const params = new URLSearchParams();
  if (q) params.set("q", q);
  for (const sector of sectors) params.append("sector", sector);
  if (program) params.set("program", program);
  if (status) params.set("status", status);
  if (hiring) params.set("hiring", "1");
  if (sort !== sorts[0].id) params.set("sort", sort);
  return params;
}

/** How many filters are on: each sector, the program, the status and hiring. Not the search. */
export const filterCount = (filters) =>
  filters.sectors.length +
  Boolean(filters.program) +
  Boolean(filters.status) +
  Boolean(filters.hiring);

/** What Clear all sets: no filter and the list's default sort. The search stays. */
export const clearedFilters = (sorts = SORTS) => ({
  sectors: [],
  program: "",
  status: "",
  hiring: false,
  sort: sorts[0].id,
});

/** Whether Clear all has anything to clear. */
export const canClearFilters = (filters, sorts = SORTS) =>
  filterCount(filters) > 0 || filters.sort !== sorts[0].id;

/** Whether a venture passes the filters, and its `text` holds every word of the search. */
export function matchesFilters(venture, filters, text) {
  if (filters.sectors.length) {
    const sectors = sectorsOf(venture);
    if (!filters.sectors.some((sector) => sectors.includes(sector))) return false;
  }
  const program = fold(filters.program);
  if (program && !(venture.programs ?? []).some((p) => fold(p) === program)) return false;
  // Only the status a member set counts: a venture with none matches no status.
  if (filters.status && statusOf(venture) !== filters.status) return false;
  if (filters.hiring && !venture.hiring) return false;
  const words = fold(filters.q).split(/\s+/).filter(Boolean);
  if (!words.length) return true;
  const haystack = fold(text);
  return words.every((word) => haystack.includes(word));
}

function founderNames(venture, peopleById) {
  const names = (venture.founderIds ?? []).map((id) => peopleById.get(id)?.name);
  return [...names, venture.otherFounders].filter(Boolean);
}

const newestFirst = (a, b) => String(b.createdAt ?? "").localeCompare(String(a.createdAt ?? ""));
const byName = (a, b) => a.name.localeCompare(b.name, "en", { sensitivity: "base" });

const ORDER = {
  // Founded most recently first, ventures without a year last; then the newest added.
  recent: (a, b) =>
    (b.foundedYear ?? -Infinity) - (a.foundedYear ?? -Infinity) || newestFirst(a, b),
  added: newestFirst,
  name: byName,
};

/** The ventures that match the search and every filter, in the chosen order. */
export function findVentures(ventures, filters, peopleById) {
  return ventures
    .filter((venture) =>
      matchesFilters(
        venture,
        filters,
        [
          venture.name,
          venture.tagline,
          venture.description,
          ...founderNames(venture, peopleById),
        ].join(" "),
      ),
    )
    .sort(ORDER[filters.sort] ?? ORDER.recent);
}
