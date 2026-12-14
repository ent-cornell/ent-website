// The portal's request handler as it runs in production: the pipeline in lib/app.js on the
// Postgres store, configured from the environment. api/router.js (Vercel) and server.js (local
// development) both use it, and so do the end-to-end tests, which pass their own environment
// and swap Google's keys for a local test key (and the blob client for a fake).
import { createHandler } from "./app.js";
import { loadConfig } from "./config.js";
import { getStore } from "./storeFactory.js";

export function createPortalHandler({ env = process.env, google, now, getBlob } = {}) {
  return createHandler({ getStore, getConfig: () => loadConfig(env), google, now, getBlob });
}
