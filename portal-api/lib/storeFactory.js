// The one store (Postgres, lib/store) a process uses, created on the first request that needs
// it. The import is lazy so a cold start that only answers /health or a 404 never loads pg.
// A failed import or connection setup is not cached: the next request tries again.
let storePromise = null;

export async function getStore({ connectionString } = {}) {
  storePromise ??= import("./store/index.js")
    .then(({ createStore }) => createStore(connectionString ? { connectionString } : {}))
    .catch((error) => {
      storePromise = null;
      throw error;
    });
  return storePromise;
}
