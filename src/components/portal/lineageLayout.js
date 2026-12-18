/*
  Where everyone sits on the lineage map, from GET /lineage's nodes. Pure, so it can be tested
  without a browser. Bigs sit above their littles, one row per generation, and each family's
  trees sit side by side, packed as tightly as their shapes allow.
*/

// Centre to centre, in drawing units: across one generation, and from one generation down.
export const NODE_GAP = 92;
export const LEVEL_GAP = 104;
// Room for a family's name above its trees, and for the last names below them.
const TOP = 76;
const BOTTOM = 64;
const TREE_GAP = 32;
const GROUP_GAP = 120;
const INSET = 16;

export const ALL = "";
export const NO_FAMILY = "\u0000none";

const familyKey = (node) => node.family?.toLowerCase() ?? NO_FAMILY;

/** Lowercase without accents, so "jose" finds "José". */
const fold = (text) =>
  String(text ?? "")
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase();

/** "JS" for "Jamie Smith", "J" for "Jamie". */
export function initials(name) {
  const words = String(name ?? "")
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (words.length === 0) return "?";
  const first = words[0][0];
  const last = words.length > 1 ? words.at(-1)[0] : "";
  return (first + last).toUpperCase();
}

/** The people `filter` keeps: everyone, one family (by key) or those without a family. */
function keep(nodes, filter) {
  if (filter === ALL) return nodes;
  return nodes.filter((node) => familyKey(node) === filter);
}

/*
  One tree, packed: each subtree keeps the left and right edge of every generation below it
  (its contour), and the next sibling moves right until no generation comes closer than
  NODE_GAP. A big sits halfway between their first and last little. Returns x for each id,
  starting at 0, and the tree's width.
*/
function packTree(rootId, littlesOf) {
  const offset = new Map();
  const seen = new Set();
  const place = (id) => {
    seen.add(id);
    const littles = (littlesOf.get(id) ?? []).filter((little) => !seen.has(little));
    if (littles.length === 0) return [[0, 0]];
    const contours = littles.map(place);
    const at = [0];
    const merged = contours[0].map(([left, right]) => [left, right]);
    for (let i = 1; i < contours.length; i++) {
      const contour = contours[i];
      let shift = -Infinity;
      for (let d = 0; d < Math.min(merged.length, contour.length); d++) {
        shift = Math.max(shift, merged[d][1] - contour[d][0] + NODE_GAP);
      }
      at.push(shift);
      contour.forEach(([left, right], d) => {
        if (d < merged.length) {
          merged[d][0] = Math.min(merged[d][0], left + shift);
          merged[d][1] = Math.max(merged[d][1], right + shift);
        } else merged.push([left + shift, right + shift]);
      });
    }
    const middle = (at[0] + at.at(-1)) / 2;
    littles.forEach((little, i) => offset.set(little, at[i] - middle));
    return [[0, 0], ...merged.map(([left, right]) => [left - middle, right - middle])];
  };
  const contour = place(rootId);

  const x = new Map([[rootId, 0]]);
  const stack = [rootId];
  while (stack.length) {
    const id = stack.pop();
    for (const little of littlesOf.get(id) ?? []) {
      if (x.has(little) || !offset.has(little)) continue;
      x.set(little, x.get(id) + offset.get(little));
      stack.push(little);
    }
  }
  const left = Math.min(...contour.map(([l]) => l));
  const right = Math.max(...contour.map(([, r]) => r));
  for (const [id, value] of x) x.set(id, value - left);
  return { x, width: right - left };
}

/**
 * The map for `nodes` (GET /lineage's), showing `filter`: ALL, NO_FAMILY or a family's
 * lowercase name. A family view starts each line at its first member of that family.
 *
 * Returns { width, height, people, links, labels }:
 *   people  [{ id, x, y, depth, node, bigId, starts }]; bigId is the big drawn on this map,
 *           and `starts` is true where someone starts a family of their own below their big's
 *   links   [{ from, to }] from big to little
 *   labels  [{ text, x, y }], one above each family
 */
export function layOutLineage(nodes, filter = ALL) {
  const shown = keep(nodes, filter);
  const byId = new Map(shown.map((node) => [node.id, node]));
  const bigOf = new Map(
    shown.map((node) => [node.id, node.bigId && byId.has(node.bigId) ? node.bigId : null]),
  );
  const littlesOf = new Map();
  for (const node of shown) {
    const bigId = bigOf.get(node.id);
    if (bigId) littlesOf.set(bigId, [...(littlesOf.get(bigId) ?? []), node.id]);
  }

  // Each tree's people and generations, from its top down.
  const depth = new Map();
  const trees = [];
  for (const node of shown) {
    if (bigOf.get(node.id)) continue;
    const members = [];
    const queue = [node.id];
    depth.set(node.id, 0);
    while (queue.length) {
      const id = queue.shift();
      members.push(id);
      for (const little of littlesOf.get(id) ?? []) {
        if (depth.has(little)) continue;
        depth.set(little, depth.get(id) + 1);
        queue.push(little);
      }
    }
    trees.push({ root: node, members });
  }

  // Families in the API's order (largest first), then trees without a family, then people
  // with no big, no littles and no family, who share one block.
  const groups = new Map();
  const alone = [];
  for (const tree of trees) {
    if (tree.members.length === 1 && !tree.root.family) {
      alone.push(tree.root);
      continue;
    }
    const key = familyKey(tree.root);
    if (!groups.has(key)) groups.set(key, { key, name: tree.root.family, trees: [] });
    groups.get(key).trees.push(tree);
  }
  const ordered = [...groups.values()].sort(
    (a, b) =>
      (a.key === NO_FAMILY) - (b.key === NO_FAMILY) ||
      b.trees.reduce((n, t) => n + t.members.length, 0) -
        a.trees.reduce((n, t) => n + t.members.length, 0) ||
      (a.key < b.key ? -1 : 1),
  );
  for (const group of ordered) group.trees.sort((a, b) => b.members.length - a.members.length);

  const levels = Math.max(1, ...[...depth.values()].map((d) => d + 1));
  const people = [];
  const labels = [];
  // INSET keeps the first family's name off the map's left edge.
  let left = INSET + NODE_GAP / 2;
  const add = (id, x, d) => {
    const node = byId.get(id);
    const bigId = bigOf.get(id);
    const big = bigId && byId.get(bigId);
    people.push({
      id,
      x,
      y: TOP + d * LEVEL_GAP,
      depth: d,
      node,
      bigId,
      starts: Boolean(big && node.family && familyKey(big) !== familyKey(node)),
    });
  };

  for (const group of ordered) {
    labels.push({ text: group.name ?? "No family", x: left - NODE_GAP / 2, y: 26 });
    group.trees.forEach((tree, i) => {
      if (i > 0) left += TREE_GAP;
      const { x, width } = packTree(tree.root.id, littlesOf);
      for (const id of tree.members) add(id, left + (x.get(id) ?? 0), depth.get(id));
      left += width + NODE_GAP;
    });
    left += GROUP_GAP - NODE_GAP;
  }
  if (alone.length) {
    labels.push({ text: "Not on a line yet", x: left - NODE_GAP / 2, y: 26 });
    const rows = Math.max(levels, 4);
    alone.forEach((node, i) => {
      add(node.id, left + Math.floor(i / rows) * NODE_GAP, i % rows);
    });
    left += Math.ceil(alone.length / rows) * NODE_GAP;
  }

  const rows = alone.length ? Math.max(levels, 4) : levels;
  const links = people.filter((p) => p.bigId).map((p) => ({ from: p.bigId, to: p.id }));
  return {
    width: Math.max(left - NODE_GAP / 2, NODE_GAP),
    height: TOP + (rows - 1) * LEVEL_GAP + BOTTOM,
    people,
    links,
    labels,
  };
}

/** The ids from `id` up to the top of its line on this map, `id` first. */
export function lineToTop(id, people) {
  const bigOf = new Map(people.map((p) => [p.id, p.bigId]));
  const line = [];
  for (let at = id; at && bigOf.has(at) && !line.includes(at); at = bigOf.get(at)) line.push(at);
  return line;
}

/** Families for the filter: [{ key, name, size }], largest first, plus "No family" if any. */
export function familyChoices(nodes, families = []) {
  const choices = families.map((family) => ({
    key: family.name.toLowerCase(),
    name: family.name,
    size: family.size,
  }));
  const none = nodes.filter((node) => !node.family).length;
  if (none > 0) choices.push({ key: NO_FAMILY, name: "No family", size: none });
  return choices;
}

/** Up to `limit` people whose name has `query` in it, names that start with it first. */
export function findOnMap(nodes, query, limit = 6) {
  const wanted = fold(query).trim();
  if (!wanted) return [];
  return nodes
    .map((node) => ({ node, at: fold(node.name).indexOf(wanted) }))
    .filter(({ at }) => at >= 0)
    .sort((a, b) => (a.at !== 0) - (b.at !== 0))
    .slice(0, limit)
    .map(({ node }) => node);
}
