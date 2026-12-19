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
    // half: about half the width of the first name printed under the circle.
    nodes.push({
      id: person.id,
      person,
      r: PERSON_RADIUS,
      side: 34,
      half: person.name.split(" ")[0].length * 3.4,
    });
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
      half: name.length * 4.3,
    });
    for (const person of members) {
      addPerson(person);
      links.push({ source: id, target: person.id });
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

  // Names hang under their circles, wide and short, which the collide circles don't cover:
  // where two would print over each other, their circles move apart, up and down, by the
  // overlap. A circle held by a drag, or by the top or bottom of the drawing, stays where it
  // is, and the other moves the whole way. Returns whether any circle moved.
  const nameTop = (n) => n.y + n.r + (n.topic ? 4 : 2);
  const nameHeight = (n) => (n.topic ? 17 : 14);
  const highest = (n) => n.r + 8;
  const lowest = (n) => height - n.r - 26;
  const separateNames = () => {
    let moved = false;
    for (let i = 0; i < nodes.length; i++) {
      for (let j = i + 1; j < nodes.length; j++) {
        const a = nodes[i];
        const b = nodes[j];
        if (a.half + b.half + 6 <= Math.abs(a.x - b.x)) continue;
        const [upper, lower] = nameTop(a) <= nameTop(b) ? [a, b] : [b, a];
        const overlap = nameTop(upper) + nameHeight(upper) - nameTop(lower);
        if (overlap <= 0.5) continue;
        moved = true;
        const upperHeld = upper.fy != null || upper.y - overlap / 2 < highest(upper);
        const lowerHeld = lower.fy != null || lower.y + overlap / 2 > lowest(lower);
        if (upperHeld && !lowerHeld) lower.y += overlap;
        else if (lowerHeld && !upperHeld) upper.y -= overlap;
        else {
          upper.y -= overlap / 2;
          lower.y += overlap / 2;
        }
      }
    }
    return moved;
  };

  const keepInside = () => {
    const moved = separateNames();
    for (const node of nodes) {
      const side = Math.max(node.r, node.side) + 8;
      node.x = Math.max(side, Math.min(width - side, node.x));
      node.y = Math.max(highest(node), Math.min(lowest(node), node.y));
    }
    return moved;
  };
  // Circles that cover each other move apart along the line between them, as the collide force
  // does while the drawing moves. Returns whether any circle moved.
  const separateCircles = () => {
    let moved = false;
    for (let i = 0; i < nodes.length; i++) {
      for (let j = i + 1; j < nodes.length; j++) {
        const a = nodes[i];
        const b = nodes[j];
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const apart = Math.hypot(dx, dy) || 1;
        const push = a.r + b.r + 4 - apart;
        if (push <= 0.5) continue;
        moved = true;
        const share = a.fy != null ? 0 : b.fy != null ? 1 : 0.5;
        a.x -= (dx / apart) * push * share;
        a.y -= (dy / apart) * push * share;
        b.x += (dx / apart) * push * (1 - share);
        b.y += (dy / apart) * push * (1 - share);
      }
    }
    return moved;
  };
  // Once the circles come to rest, names and circles that still touch get the last word: a few
  // more rounds of moving apart, with nothing pulling them back.
  const tidy = () => {
    for (let round = 0; round < 30; round++) {
      const circlesMoved = separateCircles();
      if (!keepInside() && !circlesMoved) return;
    }
  };
  // Settle most of the way before showing anything, then ease into place.
  const still = prefersStill();
  for (let i = 0; i < (still ? 300 : 120); i++) {
    simulation.tick();
    keepInside();
  }
  if (still) tidy();

  return {
    nodes,
    links,
    /** Starts moving, calling `onMove` after each step. Returns a function that stops it. */
    start(onMove) {
      simulation.on("tick", () => {
        keepInside();
        onMove();
      });
      simulation.on("end", () => {
        tidy();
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
