import { describe, expect, it } from "vitest";
import { findStudentVentures } from "./studentVenturesFilters";

describe("Student Ventures filters", () => {
  // As studentVenturesFeed.js shapes them; made-up names.
  const PAGE = [
    { title: "Tide & Table", tagline: "Supper clubs.", founder: "Sam Sample", sectors: ["Media"] },
    { title: "brightpath", founder: "Pat Example", foundedYear: 2024, status: "active" },
    { title: "Ledgerly", desc: "Bookkeeping.", foundedYear: 2025, programs: ["eLab"] },
  ];
  const all = { q: "", sectors: [], program: "", status: "", hiring: false };
  const titles = (filters) =>
    findStudentVentures(PAGE, { ...all, sort: "featured", ...filters }).map((v) => v.title);

  it("keeps the page's order, or sorts by founded year or name", () => {
    expect(titles({})).toEqual(["Tide & Table", "brightpath", "Ledgerly"]);
    expect(titles({ sort: "recent" })).toEqual(["Ledgerly", "brightpath", "Tide & Table"]);
    expect(titles({ sort: "name" })).toEqual(["brightpath", "Ledgerly", "Tide & Table"]);
  });

  it("searches names, one-liners and founders, not descriptions", () => {
    expect(titles({ q: "supper" })).toEqual(["Tide & Table"]);
    expect(titles({ q: "pat" })).toEqual(["brightpath"]);
    expect(titles({ q: "bookkeeping" })).toEqual([]);
  });

  it("filters by sector, status and program", () => {
    expect(titles({ sectors: ["Media"] })).toEqual(["Tide & Table"]);
    expect(titles({ status: "active" })).toEqual(["brightpath"]);
    expect(titles({ program: "ELAB" })).toEqual(["Ledgerly"]);
  });
});
