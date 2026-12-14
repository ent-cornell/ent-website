// GET /lineage → { nodes: [{ id, name, pledgeClass, status, bigId, family, depth, rootId,
// photo }], families: [{ name, rootIds, size }] }
import { canSeeRecord } from "../access.js";
import { buildLineage } from "../lineage.js";
import { serializeRecord } from "../serialize.js";

// Built from records serialized for the viewer, so the brother password's map can't carry a
// members-only field even if schema.js marks one later.
export function lineageFor(people, rows, principal) {
  const live = people.filter((person) => !person.deletedAt);
  return buildLineage({
    people: live.map((person) => serializeRecord("people", person, principal)),
    rows,
    visibleIds: new Set(
      live.filter((person) => canSeeRecord(principal, "people", person)).map((person) => person.id),
    ),
  });
}

export async function getLineage(ctx) {
  const [people, rows] = await Promise.all([ctx.store.list("people"), ctx.store.lineage()]);
  return { body: lineageFor(people, rows, ctx.principal) };
}
