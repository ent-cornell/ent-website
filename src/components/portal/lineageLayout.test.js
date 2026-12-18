import { describe, expect, it } from "vitest";
import {
  ALL,
  LEVEL_GAP,
  NODE_GAP,
  NO_FAMILY,
  familyChoices,
  findOnMap,
  initials,
  layOutLineage,
  lineToTop,
} from "./lineageLayout";

// Made-up people, shaped like GET /lineage's nodes.
const node = (id, bigId = null, extra = {}) => ({
  id,
  name: `Person ${id}`,
  pledgeClass: null,
  status: "active",
  bigId,
  family: null,
  depth: 0,
  rootId: id,
  photo: null,
  ...extra,
});

// About the size of the chapter: a few families, lines 13 generations deep, some loners.
function chapter() {
  const nodes = [];
  let seed = 7;
  const random = () => {
    seed = (seed * 9301 + 49297) % 233280;
    return seed / 233280;
  };
  const families = ["Oak", "Pine", "Elm", "Birch"];
  families.forEach((family, f) => {
    const top = node(`p_${family}0`, null, { family });
    nodes.push(top);
    let line = [top];
    for (let generation = 1; generation < 13; generation++) {
      const next = [];
      const count = f === 0 ? 3 : 2;
      for (let i = 0; i < count; i++) {
        const big = line[Math.floor(random() * line.length)];
        const little = node(`p_${family}${generation}x${i}`, big.id, { family });
        nodes.push(little);
        next.push(little);
      }
      line = next;
    }
  });
  for (let i = 0; i < 12; i++) nodes.push(node(`p_alone${i}`));
  return nodes;
}

const spotsOf = (layout) => new Map(layout.people.map((spot) => [spot.id, spot]));

describe("layOutLineage", () => {
  it("draws everyone once, without two people closer than the gap", () => {
    const nodes = chapter();
    const layout = layOutLineage(nodes);
    expect(layout.people).toHaveLength(nodes.length);
    expect(new Set(layout.people.map((p) => p.id)).size).toBe(nodes.length);

    const rows = new Map();
    for (const { x, y } of layout.people) rows.set(y, [...(rows.get(y) ?? []), x]);
    for (const xs of rows.values()) {
      xs.sort((a, b) => a - b);
      for (let i = 1; i < xs.length; i++) {
        expect(xs[i] - xs[i - 1]).toBeGreaterThanOrEqual(NODE_GAP - 1e-6);
      }
    }
    for (const { x, y } of layout.people) {
      expect(x).toBeGreaterThan(0);
      expect(x).toBeLessThan(layout.width);
      expect(y).toBeLessThan(layout.height);
    }
  });

  it("puts littles a generation below their big, and a big over their littles", () => {
    const nodes = [
      node("p_a", null, { family: "Oak" }),
      node("p_b", "p_a", { family: "Oak" }),
      node("p_c", "p_a", { family: "Oak" }),
      node("p_d", "p_c", { family: "Oak" }),
    ];
    const layout = layOutLineage(nodes);
    const at = spotsOf(layout);
    expect(at.get("p_b").y - at.get("p_a").y).toBe(LEVEL_GAP);
    expect(at.get("p_d").y - at.get("p_c").y).toBe(LEVEL_GAP);
    expect(at.get("p_a").x).toBe((at.get("p_b").x + at.get("p_c").x) / 2);
    expect(layout.links).toEqual(
      expect.arrayContaining([
        { from: "p_a", to: "p_b" },
        { from: "p_c", to: "p_d" },
      ]),
    );
    expect(layout.labels.map((l) => l.text)).toEqual(["Oak"]);
    // The family's name starts clear of the map's left edge.
    expect(layout.labels[0].x).toBeGreaterThanOrEqual(12);
  });

  it("groups trees by family, largest first, and keeps loners apart", () => {
    const nodes = [
      node("p_x", null, { family: "Small" }),
      node("p_y", "p_x", { family: "Small" }),
      node("p_a", null, { family: "Big" }),
      node("p_b", "p_a", { family: "Big" }),
      node("p_c", "p_a", { family: "Big" }),
      node("p_n", null),
      node("p_m", "p_n"),
      node("p_alone"),
    ];
    const layout = layOutLineage(nodes);
    expect(layout.labels.map((l) => l.text)).toEqual([
      "Big",
      "Small",
      "No family",
      "Not on a line yet",
    ]);
    const at = spotsOf(layout);
    expect(at.get("p_a").x).toBeLessThan(at.get("p_x").x);
    expect(at.get("p_x").x).toBeLessThan(at.get("p_n").x);
    expect(at.get("p_n").x).toBeLessThan(at.get("p_alone").x);
  });

  it("starts a family's view at its first member, and marks where a family starts", () => {
    const nodes = [
      node("p_a", null, { family: "Oak" }),
      node("p_b", "p_a", { family: "Ivy" }),
      node("p_c", "p_b", { family: "Ivy" }),
    ];
    const all = spotsOf(layOutLineage(nodes, ALL));
    expect(all.get("p_b").starts).toBe(true);
    expect(all.get("p_c").starts).toBe(false);

    const ivy = layOutLineage(nodes, "ivy");
    expect(ivy.people.map((p) => p.id)).toEqual(["p_b", "p_c"]);
    const at = spotsOf(ivy);
    expect(at.get("p_b").bigId).toBeNull();
    expect(at.get("p_b").depth).toBe(0);
    expect(at.get("p_c").depth).toBe(1);

    expect(layOutLineage([...nodes, node("p_z")], NO_FAMILY).people.map((p) => p.id)).toEqual([
      "p_z",
    ]);
  });

  it("lays out a chapter quickly", () => {
    const nodes = chapter();
    const started = performance.now();
    for (let i = 0; i < 20; i++) layOutLineage(nodes);
    expect((performance.now() - started) / 20).toBeLessThan(50);
  });
});

describe("lineToTop", () => {
  it("climbs from a person to the top of their line", () => {
    const nodes = [node("p_a"), node("p_b", "p_a"), node("p_c", "p_b"), node("p_d", "p_a")];
    const { people } = layOutLineage(nodes);
    expect(lineToTop("p_c", people)).toEqual(["p_c", "p_b", "p_a"]);
    expect(lineToTop("p_a", people)).toEqual(["p_a"]);
    expect(lineToTop("p_gone", people)).toEqual([]);
  });
});

describe("helpers", () => {
  it("finds names without case or accents, names that start with it first", () => {
    const nodes = [
      node("p_1", null, { name: "Ana Josefa" }),
      node("p_2", null, { name: "José Ortiz" }),
      node("p_3", null, { name: "Kim Lee" }),
    ];
    expect(findOnMap(nodes, "jos").map((n) => n.id)).toEqual(["p_2", "p_1"]);
    expect(findOnMap(nodes, "  ")).toEqual([]);
    expect(findOnMap(nodes, "zz")).toEqual([]);
  });

  it("makes initials", () => {
    expect(initials("Jamie Lee Smith")).toBe("JS");
    expect(initials("jamie")).toBe("J");
    expect(initials("")).toBe("?");
  });

  it("lists families, plus No family when someone has none", () => {
    const nodes = [node("p_a", null, { family: "Oak" }), node("p_b")];
    expect(familyChoices(nodes, [{ name: "Oak", rootIds: ["p_a"], size: 1 }])).toEqual([
      { key: "oak", name: "Oak", size: 1 },
      { key: NO_FAMILY, name: "No family", size: 1 },
    ]);
  });
});
