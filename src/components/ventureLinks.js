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

// Whitespace (a browser strips tabs and newlines from a URL), backslashes (read as "/") and
// encoded dots and slashes: any of them could turn a path into another site or a private route
// once the browser normalizes it.
const UNSAFE_PATH = /[\s\\]|%2e|%2f|%5c/i;

/**
 * An image path on this site, as written: it starts with one "/", has no "." or ".." segment
 * and nothing a browser would rewrite. Under /api/ only the public feed's logos.
 */
export function safeImage(value) {
  if (typeof value !== "string" || !/^\/[^/]/.test(value) || UNSAFE_PATH.test(value)) {
    return undefined;
  }
  if (
    value
      .split(/[?#]/)[0]
      .split("/")
      .some((part) => part === "." || part === "..")
  ) {
    return undefined;
  }
  return !value.startsWith("/api/") || value.startsWith("/api/portal/public/ventures/")
    ? value
    : undefined;
}
