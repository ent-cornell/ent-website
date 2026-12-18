import { afterEach, describe, expect, it, vi } from "vitest";
import { layOut } from "./graphLayout";

// Made-up people and interests: the repository is public. Each interest shares people with the
// next, so the circles crowd together the way the members' do.
const person = (n) => ({ id: `p_${n}`, name: `Sam${n} Example`, image: "/emblem.svg" });
const INTERESTS = [
  "Hardware prototyping",
  "Wearables",
  "Consumer products",
  "Developer tools",
  "Climate",
  "Fintech",
  "Healthcare",
  "Education technology",
  "Robotics",
  "Marketplaces",
];
const groups = INTERESTS.map((name, i) => ({
  name,
  members: Array.from({ length: 7 }, (_, k) => person(i * 4 + k)),
}));
const alone = Array.from({ length: 6 }, (_, k) => person(100 + k));

// Half the width of a name as ConnectionsGraph prints it under the circle: the interest, or a
// person's first name. Worked out here from the name itself, not read from the layout.
const half = (n) => (n.topic ? n.topic.length * 4.3 : n.person.name.split(" ")[0].length * 3.4);

// Pairs of names that cover each other.
function namesOverNames(nodes) {
  const top = (n) => n.y + n.r + (n.topic ? 4 : 2);
  const height = (n) => (n.topic ? 17 : 14);
  let pairs = 0;
  for (let i = 0; i < nodes.length; i++) {
    for (let j = i + 1; j < nodes.length; j++) {
      const [a, b] = [nodes[i], nodes[j]];
      const across = half(a) + half(b) + 6 - Math.abs(a.x - b.x);
      const down = Math.min(top(a) + height(a), top(b) + height(b)) - Math.max(top(a), top(b));
      if (across > 0 && down > 1) pairs += 1;
    }
  }
  return pairs;
}

// Pairs of circles that cover each other.
function circlesOverCircles(nodes) {
  let pairs = 0;
  for (let i = 0; i < nodes.length; i++) {
    for (let j = i + 1; j < nodes.length; j++) {
      const [a, b] = [nodes[i], nodes[j]];
      if (Math.hypot(a.x - b.x, a.y - b.y) < a.r + b.r) pairs += 1;
    }
  }
  return pairs;
}

const SCREENS = [
  ["a wide screen", 1240, 880],
  ["a phone", 480, 2000],
];

function expectInside(nodes, width, height) {
  for (const node of nodes) {
    expect(node.x).toBeGreaterThanOrEqual(0);
    expect(node.x).toBeLessThanOrEqual(width);
    expect(node.y).toBeGreaterThanOrEqual(0);
    expect(node.y).toBeLessThanOrEqual(height);
  }
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("layOut", () => {
  it.each(SCREENS)("keeps names from printing over each other on %s", (_, width, height) => {
    const { nodes } = layOut({ groups, alone, width, height });
    expect(namesOverNames(nodes)).toBe(0);
    expectInside(nodes, width, height);
  });

  it.each(SCREENS)(
    "settles at once, with names and circles apart, on %s with reduced motion",
    (_, width, height) => {
      vi.stubGlobal("matchMedia", (query) => ({
        matches: query === "(prefers-reduced-motion: reduce)",
      }));
      const { nodes } = layOut({ groups, alone, width, height });
      expect(namesOverNames(nodes)).toBe(0);
      expect(circlesOverCircles(nodes)).toBe(0);
      expectInside(nodes, width, height);
    },
  );
});
