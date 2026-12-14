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

// { nodes, families } for the people in `visibleIds`.
//   people      the live people, already serialized for the viewer (so members-only fields are
//               gone for the brother password); hidden ones may be included for family names
//   rows        store.lineage(): [{ id, bigId, depth, rootId }]
//   visibleIds  the ids the viewer may see
// A node's bigId comes from the tree, so it is null exactly when depth is 0: someone whose big
// was deleted starts a tree of their own. A visible person missing from `rows` is drawn as a
// root of their own too.
export function buildLineage({ people, rows, visibleIds }) {
  const families = effectiveFamilies(people);
  const tree = new Map(rows.map((row) => [row.id, row]));
  const nodes = people
    .filter((person) => visibleIds.has(person.id))
    .map((person) => {
      const row = tree.get(person.id);
      return {
        id: person.id,
        name: person.name ?? null,
        pledgeClass: person.pledgeClass ?? null,
        status: person.status ?? null,
        bigId: row?.bigId ?? null,
        family: families.get(person.id) ?? null,
        depth: row?.depth ?? 0,
        rootId: row?.rootId ?? person.id,
        photo: person.photo ?? null,
      };
    })
    .sort(compareNodes);
  return { nodes, families: groupFamilies(nodes) };
}
