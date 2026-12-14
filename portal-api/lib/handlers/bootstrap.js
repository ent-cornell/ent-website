// GET /bootstrap: everything the portal needs on load, in one request.
import { COLLECTIONS, nextClassName } from "../schema.js";
import { buildLineage } from "../lineage.js";
import { features, sessionView, viewFor, visibleRecords } from "../serialize.js";

// The class after the latest one in use, from the classes and people's pledge classes.
function suggestNextClass(classes, people) {
  const names = [
    ...classes.map((pledgeClass) => pledgeClass.name),
    ...people.map((person) => person.pledgeClass),
  ].filter(Boolean);
  return nextClassName(names);
}

export async function getBootstrap(ctx) {
  const { principal, store } = ctx;
  const [lists, rows, settings] = await Promise.all([
    Promise.all(COLLECTIONS.map((collection) => store.list(collection))),
    store.lineage(),
    ctx.settings(),
  ]);
  const raw = Object.fromEntries(
    COLLECTIONS.map((collection, index) => [collection, lists[index]]),
  );
  const view = viewFor(principal, raw.people);
  const data = Object.fromEntries(
    COLLECTIONS.map((collection) => [
      collection,
      visibleRecords(collection, raw[collection], view),
    ]),
  );
  const session = sessionView(principal, ctx.config, view);
  return {
    body: {
      kind: session.kind,
      role: session.role,
      status: session.status,
      account: session.account,
      person: session.person,
      ...data,
      lineage: buildLineage({ people: data.people, rows }),
      announcement: settings.announcement ?? "",
      suggestedNextClass: suggestNextClass(data.classes, data.people),
      serverTime: ctx.now().toISOString(),
      features: features(ctx.config),
    },
  };
}
