import { describe, expect, it } from "vitest";
import {
  canClearFilters,
  clearedFilters,
  filterCount,
  filterParams,
  findVentures,
  programName,
  programOptions,
  readFilters,
  sectorsOf,
  statusOf,
} from "./ventureSearch";
import { MAX_PROGRAM_LENGTH } from "./contract";

// Made-up ventures and people: the repository is public.
const people = new Map([
  ["p_aaaaaaaaaa", { id: "p_aaaaaaaaaa", name: "Pat Example" }],
  ["p_bbbbbbbbbb", { id: "p_bbbbbbbbbb", name: "Renée Sample" }],
]);
const venture = (name, extra = {}) => ({ id: `v_${name}`, name, ...extra });
const VENTURES = [
  venture("Ledgerly", {
    sectors: ["Fintech", "B2B"],
    foundedYear: 2024,
    createdAt: "2026-01-01T00:00:00Z",
    programs: ["elab"],
    founderIds: ["p_aaaaaaaaaa"],
    status: "active",
  }),
  venture("Brightpath", {
    sectors: ["AI", "Education"],
    foundedYear: 2025,
    createdAt: "2025-06-01T00:00:00Z",
    status: "acquired",
    hiring: true,
    programs: ["Kessler Fellows"],
  }),
  venture("Cellwise", {
    sectors: ["Biotech"],
    createdAt: "2026-03-01T00:00:00Z",
    description: "Faster lab assays.",
    founderIds: ["p_bbbbbbbbbb"],
    otherFounders: "Jordan Doe",
  }),
  venture("Oldco", { stage: "closed", foundedYear: 2025 }),
];
const all = { q: "", sectors: [], program: "", status: "", hiring: false, sort: "recent" };
// A list with its own sorts, as /studentVentures has.
const OTHER_SORTS = [
  { id: "featured", label: "Featured" },
  { id: "recent", label: "Most recent" },
];
const names = (filters) =>
  findVentures(VENTURES, { ...all, ...filters }, people).map((v) => v.name);

describe("venture filters", () => {
  it("round-trips through the address and leaves out the defaults", () => {
    const filters = {
      q: "lab",
      sectors: ["AI", "Fintech"],
      program: "eLab",
      status: "active",
      hiring: true,
      sort: "name",
    };
    const params = filterParams(filters);
    expect(params.toString()).toBe(
      "q=lab&sector=AI&sector=Fintech&program=eLab&status=active&hiring=1&sort=name",
    );
    expect(readFilters(params)).toEqual(filters);
    expect(filterParams(all).toString()).toBe("");
    expect(readFilters(new URLSearchParams("sort=nonsense")).sort).toBe("recent");
  });

  it("takes another list's sorts, with its first as the default", () => {
    expect(readFilters(new URLSearchParams(""), OTHER_SORTS).sort).toBe("featured");
    expect(readFilters(new URLSearchParams("sort=added"), OTHER_SORTS).sort).toBe("featured");
    const filters = { ...all, sort: "recent" };
    expect(filterParams(filters, OTHER_SORTS).toString()).toBe("sort=recent");
    expect(filterParams({ ...filters, sort: "featured" }, OTHER_SORTS).toString()).toBe("");
  });

  it("counts the filters that are on and clears them, keeping the search", () => {
    const filters = { ...all, q: "lab", sectors: ["AI", "B2B"], status: "active", hiring: true };
    expect(filterCount(filters)).toBe(4);
    expect(readFilters(new URLSearchParams("sector=AI&sector=AI")).sectors).toEqual(["AI"]);
    expect(canClearFilters(filters)).toBe(true);
    expect(canClearFilters({ ...all, q: "lab" })).toBe(false);
    expect(canClearFilters({ ...all, sort: "name" })).toBe(true);
    expect({ ...filters, ...clearedFilters() }).toEqual({ ...all, q: "lab" });
    expect(clearedFilters(OTHER_SORTS).sort).toBe("featured");
  });

  it("trims a hand-written program, drops an empty one and caps a long one", () => {
    const program = (value) => readFilters(new URLSearchParams({ program: value })).program;
    expect(program("  eLab  ")).toBe("eLab");
    expect(program(" \t ")).toBe("");
    expect(filterCount(readFilters(new URLSearchParams({ program: "   " })))).toBe(0);
    expect(program("x".repeat(500))).toHaveLength(MAX_PROGRAM_LENGTH);
    // Cut by characters, never in the middle of one.
    expect(program("😀".repeat(100))).toBe("😀".repeat(MAX_PROGRAM_LENGTH));
  });

  it("shows a venture under any of the chosen sectors", () => {
    expect(names({ sectors: ["AI"] })).toEqual(["Brightpath"]);
    expect(names({ sectors: ["AI", "Biotech"] })).toEqual(["Brightpath", "Cellwise"]);
  });

  it("filters by program however it is spelled, by status and by hiring", () => {
    expect(names({ program: "eLab" })).toEqual(["Ledgerly"]);
    expect(names({ status: "acquired" })).toEqual(["Brightpath"]);
    expect(names({ status: "closed" })).toEqual(["Oldco"]);
    // Active means marked active: a venture with no status matches no status filter.
    expect(names({ status: "active" })).toEqual(["Ledgerly"]);
    expect(names({ hiring: true })).toEqual(["Brightpath"]);
  });

  it("searches names, one-liners, descriptions and founders, accents aside", () => {
    expect(names({ q: "assays" })).toEqual(["Cellwise"]);
    expect(names({ q: "renee" })).toEqual(["Cellwise"]);
    expect(names({ q: "jordan" })).toEqual(["Cellwise"]);
    expect(names({ q: "pat ledger" })).toEqual(["Ledgerly"]);
    expect(names({ q: "nothing like it" })).toEqual([]);
  });

  it("sorts by founding year then newest added, by newest added, or A to Z", () => {
    expect(names({ sort: "recent" })).toEqual(["Brightpath", "Oldco", "Ledgerly", "Cellwise"]);
    expect(names({ sort: "added" })).toEqual(["Cellwise", "Ledgerly", "Brightpath", "Oldco"]);
    expect(names({ sort: "name" })).toEqual(["Brightpath", "Cellwise", "Ledgerly", "Oldco"]);
  });

  it("lists programs once each, eLab first and spelled eLab", () => {
    const ventures = [
      ...VENTURES,
      venture("More", { programs: ["ELAB", "Big Red Ventures", "a garage program"] }),
    ];
    expect(programOptions(ventures)).toEqual([
      "eLab",
      "a garage program",
      "Big Red Ventures",
      "Kessler Fellows",
    ]);
    expect(programName(" pre-elab ")).toBe("Pre-eLab");
  });

  it("reads ventures saved before status, and ventures with no sectors", () => {
    expect(sectorsOf(VENTURES[0])).toEqual(["Fintech", "B2B"]);
    expect(sectorsOf(VENTURES[3])).toEqual([]);
    expect(statusOf(VENTURES[3])).toBe("closed");
    expect(statusOf(venture("Bare", { stage: "building" }))).toBeNull();
  });
});
