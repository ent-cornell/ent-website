// The end-to-end tests run the handler api/router.js and server.js use (lib/handler.js) on
// Postgres: the test database, emptied before every case, configured through the environment
// as in production. Only Google is replaced, by a local signing key; the clock is the machine's.
import { afterAll } from "vitest";
import { createPortalHandler } from "../../lib/handler.js";
import { closeStores } from "../../lib/storeFactory.js";
import { ADMIN_PASSWORD, GOOGLE_CLIENT_ID, testEnv } from "../helpers/app.js";
import { createGoogle } from "../helpers/google.js";
import { createCaller } from "../helpers/http.js";
import { testDatabase } from "../store/helpers.js";

// Call at the top of a test file: the test database ({ store, sql }) for checks behind the API.
export function e2eDatabase() {
  const db = testDatabase();
  afterAll(closeStores);
  return db;
}

// A portal on the test database; `env` adds or replaces environment variables and `blob` is
// the backups' blob client (test/helpers/blob.js).
export async function createPortal(env = {}, { blob } = {}) {
  const google = await createGoogle({ audience: GOOGLE_CLIENT_ID, now: () => new Date() });
  const handle = createPortalHandler({
    env: await testEnv({ DATABASE_URL: process.env.DATABASE_URL, ...env }),
    google: { jwks: google.jwks, issuer: google.issuer },
    getBlob: async () => blob,
  });
  const caller = createCaller(handle);

  // POST /auth/google as `who` ({ sub, email, name }), with an invite token when given.
  async function signIn(who, invite) {
    const credential = await google.tokenFor(who);
    return caller.call("POST", "auth/google", {
      body: invite ? { credential, invite } : { credential },
    });
  }

  return { ...caller, handle, google, signIn, admin: () => caller.login(ADMIN_PASSWORD) };
}

// Creates a record through the API as `cookie` and returns it.
export async function created(portal, cookie, collection, body) {
  const result = await portal.call("POST", collection, { cookie, body });
  if (result.status !== 201) {
    throw new Error(`POST ${collection} answered ${result.status}: ${JSON.stringify(result.json)}`);
  }
  return result.json.item;
}
