// Session cookies: base64url(JSON payload) + "." + base64url(HMAC-SHA256(secret, the encoded
// payload)). The payload is { v: 1, kind, accountId?, inv?, pw?, epoch, iat, exp } with times
// in seconds. `inv` is the invite an account session was created with, so a new member's
// profile can take the invite's pledge class. `pw` stamps a password session with the hash it
// signed in against (see passwordStamp). Bumping settings.sessionEpoch signs everyone out.
import { createHmac, timingSafeEqual } from "node:crypto";
import { serializeCookie } from "../http/cookies.js";
import { ACCOUNT_ID, INVITE_ID } from "../ids.js";

export const SESSION_COOKIE = "ent_portal";
const SESSION_PATH = "/api/portal";

// Brothers and members stay signed in 30 days; the break-glass admin password only 12 hours.
export const SESSION_TTL = {
  password: 30 * 24 * 60 * 60,
  account: 30 * 24 * 60 * 60,
  admin: 12 * 60 * 60,
};

const TOKEN = /^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/;
const STAMP = /^[0-9a-f]{16}$/;
const MAX_TOKEN_LENGTH = 1024;
const CLOCK_SKEW_SECONDS = 60;

const seconds = (date) => Math.floor(date.getTime() / 1000);

// settings.sessionEpoch as a number. Anything that isn't one turns into NaN, which no session
// matches: a broken setting signs everyone out rather than letting old sessions back in.
export const sessionEpoch = (settings) => Number(settings?.sessionEpoch ?? 0);

function mac(secret, body) {
  return createHmac("sha256", secret).update(body).digest("base64url");
}

// The hash a password of `kind` ("password" for brothers, "admin") is checked against: the one
// saved from the admin page wins over the environment's. Null when there is none.
export function activePasswordHash(kind, settings, config) {
  const saved = kind === "admin" ? settings?.adminPasswordHash : settings?.passwordHash;
  const fromEnv = kind === "admin" ? config.adminPasswordHash : config.passwordHash;
  return saved || fromEnv || null;
}

// What a password session carries of the hash it signed in against, so a new hash, saved from
// the admin page or rotated in the environment, signs those sessions out. A keyed digest: the
// cookie holds nothing a password guess could be checked against.
export function passwordStamp(secret, hash) {
  return createHmac("sha256", secret).update(`pw:${hash}`).digest("hex").slice(0, 16);
}

export function createSessionPayload({ kind, accountId, inviteId, pw, epoch, now }) {
  const iat = seconds(now);
  const payload = { v: 1, kind };
  if (kind === "account") payload.accountId = accountId;
  if (inviteId) payload.inv = inviteId;
  if (pw && kind !== "account") payload.pw = pw;
  return { ...payload, epoch, iat, exp: iat + SESSION_TTL[kind] };
}

export function signSession(payload, secret) {
  const body = Buffer.from(JSON.stringify(payload)).toString("base64url");
  return `${body}.${mac(secret, body)}`;
}

function isWholeNumber(value) {
  return Number.isSafeInteger(value) && value >= 0;
}

function parsePayload(body) {
  let payload;
  try {
    payload = JSON.parse(Buffer.from(body, "base64url").toString("utf8"));
  } catch {
    return null;
  }
  if (!payload || typeof payload !== "object" || payload.v !== 1) return null;
  if (!Object.hasOwn(SESSION_TTL, payload.kind)) return null;
  if (![payload.epoch, payload.iat, payload.exp].every(isWholeNumber)) return null;
  const isAccount = payload.kind === "account";
  if (isAccount !== ACCOUNT_ID.test(payload.accountId ?? "")) return null;
  if (payload.inv !== undefined && !INVITE_ID.test(payload.inv)) return null;
  if (payload.pw !== undefined && (isAccount || !STAMP.test(payload.pw))) return null;
  return payload;
}

// Returns { valid: true, payload } or { valid: false, reason }.
export function verifySession(token, secret, { now, epoch }) {
  if (typeof token !== "string" || token.length > MAX_TOKEN_LENGTH || !TOKEN.test(token)) {
    return { valid: false, reason: "malformed" };
  }
  const [body, signature] = token.split(".");
  const expected = Buffer.from(mac(secret, body));
  const given = Buffer.from(signature);
  if (expected.length !== given.length || !timingSafeEqual(expected, given)) {
    return { valid: false, reason: "signature" };
  }
  const payload = parsePayload(body);
  if (!payload) return { valid: false, reason: "malformed" };
  const current = seconds(now);
  const tooLong = payload.exp - payload.iat > SESSION_TTL[payload.kind];
  if (payload.exp <= current || payload.iat > current + CLOCK_SKEW_SECONDS || tooLong) {
    return { valid: false, reason: "expired" };
  }
  if (payload.epoch !== epoch) return { valid: false, reason: "epoch" };
  return { valid: true, payload };
}

function sessionCookie(token, { kind, secure }) {
  return serializeCookie(SESSION_COOKIE, token, {
    maxAge: SESSION_TTL[kind],
    path: SESSION_PATH,
    secure,
  });
}

export function clearSessionCookie({ secure }) {
  return serializeCookie(SESSION_COOKIE, "", { maxAge: 0, path: SESSION_PATH, secure });
}

// A signed session and its Set-Cookie header.
export function issueSession({ kind, accountId, inviteId, pw, epoch, now, secret, secure }) {
  const payload = createSessionPayload({ kind, accountId, inviteId, pw, epoch, now });
  return { payload, cookie: sessionCookie(signSession(payload, secret), { kind, secure }) };
}
