// GET /lineage → { nodes: [{ id, name, pledgeClass, status, bigId, family, depth, rootId,
// photo }], families: [{ name, rootIds, size }] }
import { buildLineage } from "../lineage.js";
import { viewFor, visibleRecords } from "../serialize.js";

// Built from the people the viewer may see, serialized for them: the brother password's map
// can't carry a members-only field, and nobody but an admin gets a hidden person's place or
// family name.
export async function getLineage(ctx) {
  const [people, rows] = await Promise.all([ctx.store.list("people"), ctx.store.lineage()]);
  const view = viewFor(ctx.principal, people);
  return { body: buildLineage({ people: visibleRecords("people", people, view), rows }) };
}
