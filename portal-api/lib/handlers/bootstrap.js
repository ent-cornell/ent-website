// GET /bootstrap: everything the portal needs on load, in one request.
import { COLLECTIONS, nextClassName } from "../schema.js";
import { features, sessionView, visibleRecords } from "../serialize.js";
import { lineageFor } from "./lineage.js";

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
  const data = Object.fromEntries(
    COLLECTIONS.map((collection) => [
      collection,
      visibleRecords(collection, raw[collection], principal),
    ]),
  );
  const session = sessionView(principal, ctx.config);
  return {
    body: {
      kind: session.kind,
      role: session.role,
      status: session.status,
      account: session.account,
      person: session.person,
      ...data,
      lineage: lineageFor(raw.people, rows, principal),
      announcement: settings.announcement ?? "",
      suggestedNextClass: suggestNextClass(raw.classes, raw.people),
      serverTime: ctx.now().toISOString(),
      features: features(ctx.config),
    },
  };
}
