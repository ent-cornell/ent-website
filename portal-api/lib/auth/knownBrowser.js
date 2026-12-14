// The known-browser cookie, ent_portal_known: proof that this browser signed in with the brother
// or admin password whose hash is current. Such a browser skips the global login budget when
// that password is checked, so a flood of guesses from many addresses can't lock out the people
// who know it, while every other browser stays under the global cap. It is not a session: it
// grants nothing else, survives signing out, and stops counting once the password (or
// PORTAL_SESSION_SECRET) changes. The token is base64url({ v: 1, kind, pw, exp }) + "." + an
// HMAC under its own label, so a session can't pass for one or the other way round.
import { createHmac, timingSafeEqual } from "node:crypto";
import { parseCookies, serializeCookie } from "../http/cookies.js";
import { activePasswordHash, passwordStamp } from "./session.js";

const KNOWN_COOKIE = "ent_portal_known";
// Sent only with the login request.
const KNOWN_PATH = "/api/portal/auth/login";
const KNOWN_TTL = 365 * 24 * 60 * 60;
const KINDS = new Set(["password", "admin"]);
const TOKEN = /^[A-Za-z0-9_-]{1,256}\.[A-Za-z0-9_-]{43}$/;

const seconds = (date) => Math.floor(date.getTime() / 1000);

function mac(secret, body) {
  return createHmac("sha256", secret).update(`known:${body}`).digest("base64url");
}

// The Set-Cookie header for a browser that just signed in with the password of `kind`, whose
// stamp (passwordStamp of its hash) is `pw`.
export function knownBrowserCookie({ kind, pw, now, secret, secure }) {
  const payload = { v: 1, kind, pw, exp: seconds(now) + KNOWN_TTL };
  const body = Buffer.from(JSON.stringify(payload)).toString("base64url");
  return serializeCookie(KNOWN_COOKIE, `${body}.${mac(secret, body)}`, {
    maxAge: KNOWN_TTL,
    path: KNOWN_PATH,
    secure,
  });
}

function readPayload(token, secret) {
  if (typeof token !== "string" || !TOKEN.test(token)) return null;
  const [body, signature] = token.split(".");
  const expected = Buffer.from(mac(secret, body));
  const given = Buffer.from(signature);
  if (expected.length !== given.length || !timingSafeEqual(expected, given)) return null;
  try {
    return JSON.parse(Buffer.from(body, "base64url").toString("utf8"));
  } catch {
    return null;
  }
}

// The password kind ("password" for brothers, or "admin") the request's browser has signed in
// with while its hash was the current one, or null.
export function knownPasswordKind(request, { secret, settings, config, now }) {
  const token = parseCookies(request.headers.get("cookie")).get(KNOWN_COOKIE);
  const payload = readPayload(token, secret);
  if (!payload || payload.v !== 1 || !KINDS.has(payload.kind)) return null;
  if (!Number.isSafeInteger(payload.exp) || payload.exp <= seconds(now)) return null;
  const hash = activePasswordHash(payload.kind, settings, config);
  return hash && payload.pw === passwordStamp(secret, hash) ? payload.kind : null;
}
