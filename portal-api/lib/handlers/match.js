// GET /match?personId=&limit= → { person, people: [{ personId, score, reasons }],
// contacts: [{ contactId, score, reasons }] }. Without personId a member gets their own
// matches; the two shared passwords have no profile, so they must name one.
import { canSeeRecord } from "../access.js";
import { invalid } from "../http/errors.js";
import { intParam } from "../http/request.js";
import { match } from "../match.js";
import { serializeRecord } from "../serialize.js";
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
  // viewer could read anyway.
  const view = (collection, records) =>
    records
      .filter((record) => canSeeRecord(ctx.principal, collection, record))
      .map((record) => serializeRecord(collection, record, ctx.principal));
  const person = serializeRecord("people", target, ctx.principal);
  const result = match({
    person,
    people: view("people", people),
    contacts: view("contacts", contacts),
    ventures: view("ventures", ventures),
    limit,
  });
  return { body: { person, ...result } };
}
