// Calls a portal handler the way the site does: X-ENT-Portal: 1, JSON bodies and the session
// cookie. The API tests use it on the in-memory store, the end-to-end tests on Postgres.
import { SESSION_COOKIE } from "../../lib/auth/session.js";

// The value of the session cookie a response sets ("ent_portal=…" for a Cookie header), or null.
function sessionCookieFrom(headers) {
  const cookie = headers.getSetCookie().find((line) => line.startsWith(`${SESSION_COOKIE}=`));
  return cookie ? cookie.split(";")[0] : null;
}

export function createCaller(handle) {
  // `headers` entries set to null are removed (to drop X-ENT-Portal); `raw` sends bytes or text
  // as is; `url` replaces the request URL entirely.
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

  return { call, login };
}
