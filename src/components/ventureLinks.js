// What the Student Ventures page may render from a venture: links that open over http(s) and
// images on this site. The portal's public feed is checked by the API, and checked again here.
import { ID_PREFIX, isSitePhoto } from "../../portal-api/lib/schema.js";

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

// The public feed's uploaded logos: GET /api/portal/public/ventures/<venture id>/logo.
const PUBLIC_LOGO = new RegExp(
  `^/api/portal/public/ventures/${ID_PREFIX.ventures}_[a-z0-9]{10}/logo$`,
);

/**
 * An image on this site: a file in the site's image folders as the API takes one
 * (isSitePhoto: no "." or ".." segment, no "//", nothing a browser would rewrite), or a logo
 * the public feed serves. Nothing else under /api/.
 */
export function safeImage(value) {
  return isSitePhoto(value) || (typeof value === "string" && PUBLIC_LOGO.test(value))
    ? value
    : undefined;
}
