// The portal API wired to the in-memory store, a clock the test controls and a local Google key,
// with helpers that call it the way the site does (X-ENT-Portal: 1, JSON bodies, the session
// cookie). No database and no network.
import { createHandler } from "../../lib/app.js";
import { hashPassword } from "../../lib/auth/password.js";
import { SESSION_COOKIE, createSessionPayload, signSession } from "../../lib/auth/session.js";
import { loadConfig } from "../../lib/config.js";
import { newRecordId, randomChars } from "../../lib/ids.js";
import { createGoogle } from "./google.js";
import { createMemoryStore } from "./memoryStore.js";

export const BROTHER_PASSWORD = "brother-password-for-tests";
export const ADMIN_PASSWORD = "admin-password-for-tests";
export const SESSION_SECRET = "a-session-secret-for-tests-only-0123456789";
export const GOOGLE_CLIENT_ID = "test-client.apps.googleusercontent.com";
export const SITE_ORIGIN = "https://www.entcornell.com";
const START = new Date("2026-12-13T15:00:00.000Z");

// Cheap scrypt parameters so tests stay fast; production uses DEFAULT_SCRYPT.
export const TEST_SCRYPT = { N: 1024, r: 8, p: 1 };

let hashes = null;

function testHashes() {
  hashes ??= Promise.all([
    hashPassword(BROTHER_PASSWORD, TEST_SCRYPT),
    hashPassword(ADMIN_PASSWORD, TEST_SCRYPT),
  ]).then(([brother, admin]) => ({ brother, admin }));
  return hashes;
}

export async function testEnv(overrides = {}) {
  const { brother, admin } = await testHashes();
  const env = {
    DATABASE_URL: "postgres://test:test@127.0.0.1:5999/unused",
    PORTAL_SESSION_SECRET: SESSION_SECRET,
    PORTAL_PASSWORD_HASH: brother,
    PORTAL_ADMIN_PASSWORD_HASH: admin,
    GOOGLE_CLIENT_ID,
    ...overrides,
  };
  return Object.fromEntries(Object.entries(env).filter(([, value]) => value !== undefined));
}

// The value of the session cookie a response sets ("ent_portal=…" for a Cookie header), or null.
function sessionCookieFrom(headers) {
  const cookie = headers.getSetCookie().find((line) => line.startsWith(`${SESSION_COOKIE}=`));
  return cookie ? cookie.split(";")[0] : null;
}

export async function createTestApp({ env = {}, getStore, now: start = START } = {}) {
  const clock = { now: new Date(start) };
  const now = () => new Date(clock.now);
  const store = createMemoryStore({ now });
  const config = loadConfig(await testEnv(env));
  const google = await createGoogle({ audience: GOOGLE_CLIENT_ID, now });
  const handle = createHandler({
    getStore: getStore ?? (async () => store),
    getConfig: () => config,
    now,
    google: { jwks: google.jwks, issuer: google.issuer },
  });

  // Calls the API. `headers` entries set to null are removed (to drop X-ENT-Portal); `raw` sends
  // bytes or text as is; `url` replaces the request URL entirely.
  async function call(method, route, options = {}) {
    const { body, raw, headers = {}, cookie, url } = options;
    const sent = new Headers({ "X-ENT-Portal": "1" });
    for (const [name, value] of Object.entries(headers)) {
      if (value === null) sent.delete(name);
      else sent.set(name, value);
    }
    if (cookie) sent.set("Cookie", cookie);
    let payload;
    if (raw !== undefined) {
      payload = raw;
    } else if (body !== undefined) {
      payload = JSON.stringify(body);
      if (!sent.has("content-type")) sent.set("Content-Type", "application/json");
    }
    const target = url ?? `https://portal.test/api/portal/${route}`;
    const response = await handle(new Request(target, { method, headers: sent, body: payload }));
    const bytes = Buffer.from(await response.arrayBuffer());
    const text = bytes.toString("utf8");
    let json = null;
    if ((response.headers.get("content-type") ?? "").includes("application/json")) {
      json = JSON.parse(text);
    }
    return {
      status: response.status,
      headers: response.headers,
      json,
      bytes,
      cookie: sessionCookieFrom(response.headers),
    };
  }

  async function login(password) {
    const result = await call("POST", "auth/login", { body: { password } });
    return result.cookie;
  }

  async function sessionCookie({ kind = "account", accountId, inviteId } = {}) {
    const { sessionEpoch } = await store.settings.get();
    const payload = createSessionPayload({
      kind,
      accountId,
      inviteId,
      epoch: sessionEpoch,
      now: now(),
    });
    return `${SESSION_COOKIE}=${signSession(payload, SESSION_SECRET)}`;
  }

  function addPerson(fields = {}) {
    const record = { id: newRecordId("people"), name: "Test Brother", status: "active", ...fields };
    return store.create("people", record, { actor: "Seed" });
  }

  function addRecord(collection, fields) {
    return store.create(collection, { id: newRecordId(collection), ...fields }, { actor: "Seed" });
  }

  function addAccount(fields = {}) {
    const id = randomChars(8);
    return store.accounts.create({
      googleSub: `google-${id}`,
      email: `${id}@example.com`,
      emailVerified: true,
      name: `Member ${id}`,
      pictureUrl: null,
      personId: null,
      role: "member",
      status: "active",
      verifiedVia: "admin",
      requestNote: null,
      ...fields,
    });
  }

  // An active account linked to a new person, and a cookie for it.
  async function member({ person = {}, account = {} } = {}) {
    const record = await addPerson(person);
    const created = await addAccount({ personId: record.id, ...account });
    return {
      person: record,
      account: created,
      cookie: await sessionCookie({ accountId: created.id }),
    };
  }

  async function adminAccount(options = {}) {
    return member({ ...options, account: { role: "admin", ...options.account } });
  }

  function advance(seconds) {
    clock.now = new Date(clock.now.getTime() + seconds * 1000);
  }

  return {
    call,
    login,
    sessionCookie,
    addPerson,
    addRecord,
    addAccount,
    member,
    adminAccount,
    advance,
    now,
    store,
    config,
    google,
  };
}
