/*
  The portal's only way to the API (portal-api/, see its README). Every call goes to
  /api/portal on the site's own origin with the X-ENT-Portal header the API asks for, and the
  session travels as an HttpOnly cookie: nothing about it is kept in JavaScript.

    const { item } = await api.patch(`ventures/${id}`, changes, { version: venture.version });

  A failed call throws a PortalError with the API's error code (or "network" when the API
  can't be reached).
*/
const BASE = "/api/portal/";

// Sent on window when a call finds the session gone, so the gate can ask to sign in again.
export const SESSION_ENDED = "ent-portal:session-ended";

export class PortalError extends Error {
  constructor(message, { status = 0, code = "network", fields = null, retryAfter = null } = {}) {
    super(message);
    this.name = "PortalError";
    this.status = status;
    this.code = code;
    this.fields = fields;
    // Seconds to wait before trying again, from the Retry-After of a 429.
    this.retryAfter = retryAfter;
  }
}

async function request(method, path, { body, file, version } = {}) {
  const headers = { "X-ENT-Portal": "1", Accept: "application/json" };
  // A file goes as its own bytes (POST /photos), anything else as JSON.
  if (file !== undefined) headers["Content-Type"] = file.type || "application/octet-stream";
  else if (body !== undefined) headers["Content-Type"] = "application/json";
  if (version !== undefined && version !== null) headers["If-Match"] = String(version);

  let response;
  try {
    response = await fetch(BASE + path, {
      method,
      headers,
      credentials: "same-origin",
      // Only the origin, never the page's address: it may hold search terms.
      referrerPolicy: "strict-origin",
      body: file ?? (body === undefined ? undefined : JSON.stringify(body)),
    });
  } catch {
    throw new PortalError("Can't reach the portal. Check your connection and try again.");
  }

  const payload = await response.json().catch(() => null);
  if (response.ok) return payload;

  const error = payload?.error ?? {};
  const retryAfter = Number(response.headers.get("Retry-After")) || null;
  // Signing in answers 401 for a wrong password: only other calls mean the session ended.
  if (response.status === 401 && !path.startsWith("auth/")) {
    window.dispatchEvent(new Event(SESSION_ENDED));
  }
  throw new PortalError(error.message || "Something went wrong. Try again.", {
    status: response.status,
    code: error.code || "server_error",
    fields: error.fields ?? null,
    retryAfter,
  });
}

export const api = {
  get: (path) => request("GET", path),
  post: (path, body) => request("POST", path, { body }),
  patch: (path, body, { version } = {}) => request("PATCH", path, { body, version }),
  put: (path, body) => request("PUT", path, { body }),
  del: (path) => request("DELETE", path),
  // Sends an image as the body: `const { photo } = await api.upload("photos", file)`.
  upload: (path, file) => request("POST", path, { file }),
};

// A site image as the API stores one (SITE_PHOTO in portal-api/lib/validate.js): a plain path
// with no "//", "." or ".." that a browser could turn into another site or route.
const SITE_PHOTO = /^\/[A-Za-z0-9_.'-][A-Za-z0-9/_.'-]*$/;
// An email a mailto: link can't smuggle recipients or a message into: no ?, &, %, #, / or comma.
const PLAIN_EMAIL = /^[A-Za-z0-9._+'-]+@[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)+$/;

/** The address of a person's photo or a venture's logo: a site image or an upload. */
export function photoUrl(photo) {
  if (typeof photo !== "string" || !photo) return null;
  if (photo.startsWith("upload:")) return `${BASE}photos/${encodeURIComponent(photo.slice(7))}`;
  const plain = SITE_PHOTO.test(photo) && !photo.split("/").some((p) => p === "." || p === "..");
  return plain && !photo.includes("//") ? photo : null;
}

/** A stored link as an href: http(s) only, else null. The API checks too; this is the backstop. */
export function linkHref(value) {
  if (typeof value !== "string" || !/^https?:\/\//i.test(value.trim())) return null;
  try {
    const url = new URL(value.trim());
    return ["http:", "https:"].includes(url.protocol) && url.hostname ? value.trim() : null;
  } catch {
    return null;
  }
}

/** A mailto: link for a plain email address, else null. */
export function mailHref(email) {
  return typeof email === "string" && PLAIN_EMAIL.test(email) ? `mailto:${email}` : null;
}

/** "Try again in 3 minutes." for a 429, from its Retry-After. */
export function waitMessage(error) {
  const minutes = Math.max(1, Math.ceil((error.retryAfter ?? 60) / 60));
  return `Too many tries. Try again in ${minutes} minute${minutes === 1 ? "" : "s"}.`;
}
