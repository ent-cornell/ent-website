// Search, filters and sort for the Ventures page. They live in the address (?q=, ?sector=,
// ?program=, ?status=, ?hiring=1, ?sort=), so a filtered list can be shared as a link.
import { PROGRAM_SUGGESTIONS, VENTURE_STATUSES } from "./ventureOptions";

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

// Ventures saved before sectors existed still show their old category.
export function sectorsOf(venture) {
  if (venture.sectors?.length) return venture.sectors;
  return venture.category ? [venture.category] : [];
}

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

export function readFilters(params) {
  const sort = params.get("sort");
  return {
    q: params.get("q") ?? "",
    sectors: params.getAll("sector"),
    program: params.get("program") ?? "",
    status: params.get("status") ?? "",
    hiring: params.get("hiring") === "1",
    sort: SORTS.some((option) => option.id === sort) ? sort : "recent",
  };
}

export function filterParams({ q, sectors, program, status, hiring, sort }) {
  const params = new URLSearchParams();
  if (q) params.set("q", q);
  for (const sector of sectors) params.append("sector", sector);
  if (program) params.set("program", program);
  if (status) params.set("status", status);
  if (hiring) params.set("hiring", "1");
  if (sort !== "recent") params.set("sort", sort);
  return params;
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
  const words = fold(filters.q).split(/\s+/).filter(Boolean);
  const program = fold(filters.program);
  return ventures
    .filter((venture) => {
      if (filters.sectors.length) {
        const sectors = sectorsOf(venture);
        if (!filters.sectors.some((sector) => sectors.includes(sector))) return false;
      }
      if (program && !(venture.programs ?? []).some((p) => fold(p) === program)) return false;
      // A venture nobody marked acquired or closed counts as active.
      if (filters.status && (statusOf(venture) ?? "active") !== filters.status) return false;
      if (filters.hiring && !venture.hiring) return false;
      if (!words.length) return true;
      const text = fold(
        [
          venture.name,
          venture.tagline,
          venture.description,
          ...founderNames(venture, peopleById),
        ].join(" "),
      );
      return words.every((word) => text.includes(word));
    })
    .sort(ORDER[filters.sort] ?? ORDER.recent);
}
