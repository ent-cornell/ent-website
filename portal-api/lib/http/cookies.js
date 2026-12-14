// Cookie header parsing and Set-Cookie serialization, for the session and known-browser cookies,
// whose values are base64url, so no value encoding is needed.

// Returns a Map of name → value. The first occurrence wins: browsers send the cookie with the
// most specific path first.
export function parseCookies(header) {
  const cookies = new Map();
  for (const part of String(header ?? "").split(";")) {
    const index = part.indexOf("=");
    if (index <= 0) continue;
    const name = part.slice(0, index).trim();
    if (name && !cookies.has(name)) cookies.set(name, part.slice(index + 1).trim());
  }
  return cookies;
}

export function serializeCookie(
  name,
  value,
  { maxAge, path = "/", httpOnly = true, secure = true, sameSite = "Strict" } = {},
) {
  const parts = [`${name}=${value}`, `Path=${path}`];
  if (maxAge !== undefined) parts.push(`Max-Age=${Math.max(0, Math.floor(maxAge))}`);
  if (httpOnly) parts.push("HttpOnly");
  if (secure) parts.push("Secure");
  if (sameSite) parts.push(`SameSite=${sameSite}`);
  return parts.join("; ");
}
