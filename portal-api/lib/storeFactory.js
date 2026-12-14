// The store (Postgres, lib/store) a process uses: one per connection string, made on the first
// request that needs it. Its pool opens on the first query, so a cold start that only answers a
// 404 or an OPTIONS request never connects.
import { createStore } from "./store/index.js";

const stores = new Map();

export function getStore({ connectionString } = {}) {
  const key = connectionString ?? "";
  if (!stores.has(key)) stores.set(key, createStore(connectionString ? { connectionString } : {}));
  return stores.get(key);
}

// Ends every pool. Tests call it when they finish; a later getStore() starts over.
export async function closeStores() {
  const open = [...stores.values()];
  stores.clear();
  await Promise.all(open.map((store) => store.close()));
}
