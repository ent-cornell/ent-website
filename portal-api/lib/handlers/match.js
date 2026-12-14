// GET /match?personId=&limit= → { person, people: [{ personId, score, reasons }],
// contacts: [{ contactId, score, reasons }] }. Without personId a member gets their own
// matches; the two shared passwords have no profile, so they must name one.
import { invalid } from "../http/errors.js";
import { intParam } from "../http/request.js";
import { match } from "../match.js";
import { serializeRecord, viewFor, visibleRecords } from "../serialize.js";
import { loadVisible } from "./records.js";

async function targetPerson(ctx) {
  const personId = ctx.query.get("personId");
  if (personId) return loadVisible(ctx, "people", personId);
  if (ctx.principal.person) return ctx.principal.person;
  throw invalid("Choose whose matches to show.", { personId: "required" });
}

export async function getMatches(ctx) {
  const limit = intParam(ctx.query.get("limit"), { name: "limit", min: 1, max: 50, fallback: 12 });
  const target = await targetPerson(ctx);
  const [people, contacts, ventures] = await Promise.all([
    ctx.store.list("people"),
    ctx.store.list("contacts"),
    ctx.store.list("ventures"),
  ]);
  // Scored on what the viewer may see, serialized for them: reasons can only name what the
  // viewer could read anyway, and families come out as on the viewer's lineage map.
  const view = viewFor(ctx.principal, people);
  const person = serializeRecord("people", target, view);
  const result = match({
    person,
    people: visibleRecords("people", people, view),
    contacts: visibleRecords("contacts", contacts, view),
    ventures: visibleRecords("ventures", ventures, view),
    limit,
  });
  return { body: { person, ...result } };
}
