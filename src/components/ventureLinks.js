// What the Student Ventures page may render from a venture: links that open over http(s) and
// images on this site. The portal's public feed is checked by the API, and checked again here.

/** An http(s) link, with https:// added when it has no scheme ("venture.com"), or undefined. */
export function safeLink(value) {
  if (typeof value !== "string" || !value.trim()) return undefined;
  const link = /^[a-z][\w+.-]*:/i.test(value.trim()) ? value.trim() : `https://${value.trim()}`;
  try {
    return ["http:", "https:"].includes(new URL(link).protocol) ? link : undefined;
  } catch {
    return undefined;
  }
}

/** An image path on this site; under /api/ only the public feed's logos. */
export function safeImage(value) {
  if (typeof value !== "string" || !/^\/[^/\\]/.test(value)) return undefined;
  return !value.startsWith("/api/") || value.startsWith("/api/portal/public/") ? value : undefined;
}
