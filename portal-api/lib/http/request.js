// Reading requests: which route they ask for, the CSRF and origin checks, and bodies with size
// limits and content-type checks.
import { forbidden, invalid, tooLarge, unsupportedMediaType } from "./errors.js";

export const API_PREFIX = "/api/portal";

const WRITE_METHODS = new Set(["POST", "PUT", "PATCH", "DELETE"]);
const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]"]);

// The route a request asks for, without slashes at either end ("" is the root). On Vercel the
// rewrite in vercel.json passes it as __route, already decoded; locally it is the path after
// /api/portal. Null when the path can't be decoded.
export function routeOf(url) {
  let route = url.searchParams.get("__route");
  if (route === null) {
    const { pathname } = url;
    const underPrefix = pathname === API_PREFIX || pathname.startsWith(`${API_PREFIX}/`);
    try {
      route = decodeURIComponent(underPrefix ? pathname.slice(API_PREFIX.length) : pathname);
    } catch {
      return null;
    }
  }
  return route.replace(/^\/+|\/+$/g, "");
}

export function isWriteMethod(method) {
  return WRITE_METHODS.has(method);
}

// A cross-site page can't add a custom header without a CORS preflight, which this API never
// approves, so requiring one blocks forged requests.
export function requirePortalHeader(headers) {
  if (headers.get("x-ent-portal") !== "1") {
    throw forbidden("Requests to the portal must send the X-ENT-Portal: 1 header.");
  }
}

export function requireAllowedOrigin(headers, allowedOrigins) {
  const origin = headers.get("origin");
  if (origin === null) return;
  if (!allowedOrigins.includes(origin.trim().toLowerCase())) {
    throw forbidden("This site can't make changes to the portal.");
  }
}

// Plain http on the local machine: the dev server, where a Secure cookie would never be sent.
export function isLocalHttp(url) {
  return url.protocol === "http:" && LOCAL_HOSTS.has(url.hostname);
}

function mediaType(headers) {
  const value = headers.get("content-type");
  return value === null ? null : value.split(";")[0].trim().toLowerCase();
}

// The body's bytes, refusing more than `limit` bytes whether or not Content-Length says so.
export async function readBytes(request, limit) {
  const declared = request.headers.get("content-length");
  if (declared !== null && Number(declared) > limit) throw tooLarge();
  if (!request.body) return Buffer.alloc(0);
  const reader = request.body.getReader();
  const chunks = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > limit) {
      await reader.cancel().catch(() => {});
      throw tooLarge();
    }
    chunks.push(value);
  }
  return Buffer.concat(chunks, size);
}

// A JSON object body. An empty body reads as {} so body-less POSTs need no Content-Type.
export async function readJson(request, limit) {
  const type = mediaType(request.headers);
  if (type !== null && type !== "application/json") throw unsupportedMediaType();
  const bytes = await readBytes(request, limit);
  if (bytes.length === 0) return {};
  if (type === null) throw unsupportedMediaType();
  let parsed;
  try {
    parsed = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
  } catch {
    throw invalid("The body isn't valid JSON.");
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw invalid("The body must be a JSON object.");
  }
  return parsed;
}

// If-Match carries the version the client last saw ("3", "\"3\"" or W/"3"); "*" means any.
export function parseIfMatch(headers) {
  const raw = headers.get("if-match");
  if (raw === null || raw.trim() === "" || raw.trim() === "*") return undefined;
  const match = /^\s*(?:W\/)?"?(\d{1,9})"?\s*$/.exec(raw);
  if (!match || Number(match[1]) < 1) {
    throw invalid("If-Match must be the record's version number.");
  }
  return Number(match[1]);
}

// A whole-number query parameter within [min, max]; `fallback` when it is missing or empty.
export function intParam(value, { name, min, max, fallback }) {
  if (value === null || value === "") return fallback;
  const number = /^-?\d{1,16}$/.test(value) ? Number(value) : Number.NaN;
  if (!Number.isSafeInteger(number) || number < min || number > max) {
    throw invalid(`${name} must be a whole number from ${min} to ${max}.`, {
      [name]: `must be a whole number from ${min} to ${max}`,
    });
  }
  return number;
}
