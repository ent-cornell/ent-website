// The lineage map's data, pure: families and the node list GET /lineage returns. The tree
// itself (depth and root per person) comes from store.lineage(), which walks bigId in SQL.

const norm = (value) =>
  String(value ?? "")
    .trim()
    .replace(/\s+/g, " ");

// Plain code-point order: the same on every machine, unlike localeCompare.
export const byText = (a, b) => (a < b ? -1 : a > b ? 1 : 0);

// The family each person belongs to: their own family name, else their big's, up the line.
// Returns a Map of id → name or null. A loop (which the database prevents) just ends the walk.
export function effectiveFamilies(people) {
  const byId = new Map(people.map((person) => [person.id, person]));
  const families = new Map();
  for (const person of people) {
    const chain = [];
    let current = person;
    let found = null;
    while (current && !chain.includes(current.id)) {
      if (families.has(current.id)) {
        found = families.get(current.id);
        break;
      }
      chain.push(current.id);
      found = norm(current.family) || null;
      if (found) break;
      current = current.bigId ? byId.get(current.bigId) : null;
    }
    for (const id of chain) families.set(id, found);
  }
  return families;
}

function compareNodes(a, b) {
  return (
    a.depth - b.depth ||
    byText((a.name ?? "").toLowerCase(), (b.name ?? "").toLowerCase()) ||
    byText(a.id, b.id)
  );
}

function groupFamilies(nodes) {
  const groups = new Map();
  for (const node of nodes) {
    if (!node.family) continue;
    const key = node.family.toLowerCase();
    if (!groups.has(key)) groups.set(key, { name: node.family, rootIds: new Set(), size: 0 });
    const group = groups.get(key);
    group.rootIds.add(node.rootId);
    group.size += 1;
  }
  return [...groups.values()]
    .map((group) => ({
      name: group.name,
      rootIds: [...group.rootIds].sort(byText),
      size: group.size,
    }))
    .sort((a, b) => b.size - a.size || byText(a.name.toLowerCase(), b.name.toLowerCase()));
}

// Where each visible person sits in the viewer's map: id → { bigId, depth, rootId }. A big the
// viewer can't see counts as no big, so a hidden person's id never reaches the map (not as a
// bigId, a rootId or a family root): their littles start trees of their own. For an admin, who
// sees everyone, this is the same tree store.lineage() walked. A loop (which the database
// prevents) just ends the walk.
function placeVisible(rows, visibleIds) {
  const bigOf = new Map(rows.map((row) => [row.id, row.bigId ?? null]));
  const visibleBig = (id) => {
    const bigId = bigOf.get(id) ?? null;
    return bigId && visibleIds.has(bigId) ? bigId : null;
  };
  const placed = new Map();
  for (const id of visibleIds) {
    const chain = [];
    let current = id;
    while (current && !placed.has(current) && !chain.includes(current)) {
      chain.push(current);
      current = visibleBig(current);
    }
    let above = current ? (placed.get(current) ?? null) : null;
    for (const member of chain.reverse()) {
      const bigId = above ? visibleBig(member) : null;
      const place = bigId
        ? { bigId, depth: above.depth + 1, rootId: above.rootId }
        : { bigId: null, depth: 0, rootId: member };
      placed.set(member, place);
      above = place;
    }
  }
  return placed;
}

// { nodes, families } for the people the viewer may see.
//   people  the live people the viewer may see (everyone for an admin), already serialized for
//           them, so members-only fields are gone for the brother password
//   rows    store.lineage(): [{ id, bigId, depth, rootId }]
// A node's bigId is null exactly when depth is 0: someone whose big was deleted, or is hidden
// from this viewer, starts a tree of their own. A visible person missing from `rows` is drawn
// as a root of their own too. Family names pass down only through people in `people`, so a
// name set on a hidden person never reaches the viewer, the same as in GET /match.
export function buildLineage({ people, rows }) {
  const families = effectiveFamilies(people);
  const placed = placeVisible(rows, new Set(people.map((person) => person.id)));
  const nodes = people
    .map((person) => {
      const place = placed.get(person.id) ?? { bigId: null, depth: 0, rootId: person.id };
      return {
        id: person.id,
        name: person.name ?? null,
        pledgeClass: person.pledgeClass ?? null,
        status: person.status ?? null,
        bigId: place.bigId,
        family: families.get(person.id) ?? null,
        depth: place.depth,
        rootId: place.rootId,
        photo: person.photo ?? null,
      };
    })
    .sort(compareNodes);
  return { nodes, families: groupFamilies(nodes) };
}
