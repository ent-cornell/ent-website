// Runs a scenario on the in-memory store and on the Postgres store, for
// test/store/contract.test.js and ventureNames.test.js: each step's value, or its StoreError's
// code and details. Times and the account and invite ids the stores generate differ by nature,
// so they become placeholders before the comparison.
import { StoreError } from "../../lib/store/errors.js";
import { createMemoryStore } from "../helpers/memoryStore.js";

const TIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;
const GENERATED = /^(a|inv)_[a-z0-9]{10}$/;

// Record ids in creation order, so both stores list records in the same order whatever the
// clock says: Postgres orders by created_at, then id.
export const id = (prefix, n) => `${prefix}_${String(n).padStart(10, "0")}`;

// A clock that never repeats a millisecond, like Postgres's microsecond timestamps.
function steadyClock() {
  let last = 0;
  return () => {
    last = Math.max(Date.now(), last + 1);
    return new Date(last);
  };
}

function scrubber() {
  const names = new Map();
  const scrub = (value) => {
    if (typeof value === "string") {
      if (TIME.test(value)) return "<time>";
      if (!GENERATED.test(value)) return value;
      if (!names.has(value)) names.set(value, `<${value.split("_")[0]} ${names.size + 1}>`);
      return names.get(value);
    }
    if (value instanceof Uint8Array) return `<bytes ${Buffer.from(value).toString("hex")}>`;
    if (Array.isArray(value)) return value.map(scrub);
    if (value && typeof value === "object") {
      return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, scrub(item)]));
    }
    return value;
  };
  return scrub;
}

// What each step of `scenario` gave: its value, or its StoreError's code and details.
async function outcomes(store, scenario) {
  const scrub = scrubber();
  const results = [];
  const step = async (work) => {
    try {
      const value = await work();
      results.push(scrub(value ?? null));
      return value;
    } catch (error) {
      if (!(error instanceof StoreError)) throw error;
      results.push({ error: error.code, details: scrub(error.details) });
      return undefined;
    }
  };
  await scenario(store, step);
  return results;
}

// db: the test database from testDatabase() in helpers.js.
export function bothStores(db) {
  return async (scenario) => {
    const memory = await outcomes(createMemoryStore({ now: steadyClock() }), scenario);
    const postgres = await outcomes(db.store, scenario);
    return { memory, postgres };
  };
}
