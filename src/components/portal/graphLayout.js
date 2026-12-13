import { forceCollide, forceLink, forceManyBody, forceSimulation, forceX, forceY } from "d3-force";

export const PERSON_RADIUS = 19;

const prefersStill = () => window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;

function nodesAndLinks(groups, alone) {
  const nodes = [];
  const links = [];
  const added = new Set();
  const addPerson = (person) => {
    if (added.has(person)) return;
    added.add(person);
    nodes.push({ id: person.email, person, r: PERSON_RADIUS, side: 34 });
  };
  for (const { name, members } of groups) {
    const id = `topic:${name}`;
    const count = members.length;
    nodes.push({
      id,
      topic: name,
      count,
      r: 18 + Math.sqrt(count) * 4.5,
      // About half the width of its name, which must fit inside the drawing too.
      side: name.length * 4.3,
    });
    for (const person of members) {
      addPerson(person);
      links.push({ source: id, target: person.email });
    }
  }
  alone.forEach(addPerson);
  return { nodes, links };
}

/**
 * Topics and people as circles that attract and repel each other until they settle.
 * Returns the circles and lines, already in place, and the ways to move them.
 */
export function layOut({ groups, alone, width, height }) {
  const { nodes, links } = nodesAndLinks(groups, alone);
  const wide = width > height;
  // Loose links where everyone shares a lot, tight ones where groups are small and separate.
  const degree = new Map();
  for (const { source, target } of links) {
    degree.set(source, (degree.get(source) ?? 0) + 1);
    degree.set(target, (degree.get(target) ?? 0) + 1);
  }
  const simulation = forceSimulation(nodes)
    .force(
      "link",
      forceLink(links)
        .id((n) => n.id)
        .distance((l) => l.source.r + 60)
        .strength((l) => 0.6 / Math.min(degree.get(l.source.id), degree.get(l.target.id))),
    )
    .force(
      "charge",
      forceManyBody().strength((n) => (n.topic ? -280 - n.count * 45 : -130)),
    )
    .force(
      "collide",
      forceCollide((n) => (n.topic ? Math.max(n.r + 24, n.side * 0.6) : n.r + 13)).iterations(3),
    )
    .force("x", forceX(width / 2).strength(wide ? 0.035 : 0.12))
    .force("y", forceY(height / 2).strength(wide ? 0.085 : 0.035))
    .stop();

  const keepInside = () => {
    for (const node of nodes) {
      const side = Math.max(node.r, node.side) + 8;
      node.x = Math.max(side, Math.min(width - side, node.x));
      node.y = Math.max(node.r + 8, Math.min(height - node.r - 26, node.y));
    }
  };
  // Settle most of the way before showing anything, then ease into place.
  const still = prefersStill();
  for (let i = 0; i < (still ? 300 : 120); i++) {
    simulation.tick();
    keepInside();
  }

  return {
    nodes,
    links,
    /** Starts moving, calling `onMove` after each step. Returns a function that stops it. */
    start(onMove) {
      simulation.on("tick", () => {
        keepInside();
        onMove();
      });
      if (!still) simulation.restart();
      return () => simulation.stop();
    },
    drag(node, x, y) {
      if (node.fx == null) simulation.alphaTarget(0.25).restart();
      node.fx = x;
      node.fy = y;
    },
    drop(node) {
      node.fx = null;
      node.fy = null;
      simulation.alphaTarget(0);
    },
  };
}
