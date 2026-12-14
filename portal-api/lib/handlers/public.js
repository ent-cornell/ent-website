// The feed behind the public Student Ventures page on www.entcornell.com: GET /public/ventures
// and GET /public/ventures/:id/logo. Like /health they need no session and no X-ENT-Portal
// header, and the CDN may cache them for a few minutes, so a busy page costs the database
// little. They carry only the ventures members chose to show (showOnSite) and an admin
// approved (siteApprovedAt), with their public fields, never the approval itself: never the deck, funding, what they are looking for, sources, authors, versions or
// anyone's id. Founders are named as the brother password would see them (viewFor), so a
// hidden or deleted member never shows.
import { SIGNED_OUT } from "../auth/principal.js";
import { notFound } from "../http/errors.js";
import { API_PREFIX } from "../http/request.js";
import { PHOTO_ID, recordIdPattern } from "../ids.js";
import { isSitePhoto } from "../schema.js";
import { viewFor } from "../serialize.js";

// Browsers keep an answer a minute and the CDN five, so a venture taken off the site leaves the
// feed within about five minutes (the site's own static list may still show it).
const PUBLIC_CACHE_CONTROL = "public, max-age=60, s-maxage=300";

// The venture fields the public page gets as they are stored.
const PUBLIC_FIELDS = [
  "id",
  "name",
  "tagline",
  "description",
  "sectors",
  "status",
  "foundedYear",
  "location",
  "website",
  "instagram",
  "linkedin",
  "programs",
  "awards",
  "hiring",
];

const UPLOAD_PREFIX = "upload:";
const IMAGE_TYPES = new Set(["image/webp", "image/jpeg", "image/png"]);

const isShown = (venture) =>
  Boolean(venture && !venture.deletedAt && venture.showOnSite && venture.siteApprovedAt);

function uploadId(logo) {
  if (typeof logo !== "string" || !logo.startsWith(UPLOAD_PREFIX)) return null;
  const id = logo.slice(UPLOAD_PREFIX.length);
  return PHOTO_ID.test(id) ? id : null;
}

// A file in the site's image folders as stored ("/images/x.webp"), an uploaded logo as the
// public route that serves it, or null: an older stored value that isSitePhoto refuses now is
// never listed.
function logoUrl(venture) {
  if (!venture.logo) return null;
  if (!venture.logo.startsWith(UPLOAD_PREFIX))
    return isSitePhoto(venture.logo) ? venture.logo : null;
  return uploadId(venture.logo) ? `${API_PREFIX}/public/ventures/${venture.id}/logo` : null;
}

function publicVenture(venture, names, view) {
  const out = Object.fromEntries(PUBLIC_FIELDS.map((key) => [key, venture[key] ?? null]));
  out.logoUrl = logoUrl(venture);
  out.founders = (venture.founderIds ?? [])
    .filter((id) => view.seesPerson(id) && names.has(id))
    .map((id) => names.get(id));
  out.otherFounders = venture.otherFounders ?? null;
  return out;
}

const byName = (a, b) =>
  a.name.localeCompare(b.name, "en", { sensitivity: "base" }) || (a.id < b.id ? -1 : 1);

// GET /public/ventures → { ventures }, by name.
export async function listPublicVentures(ctx) {
  const [ventures, people] = await Promise.all([
    ctx.store.list("ventures"),
    ctx.store.list("people"),
  ]);
  const view = viewFor(SIGNED_OUT, people);
  const names = new Map(people.map((person) => [person.id, person.name]));
  const shown = ventures.filter(isShown).map((venture) => publicVenture(venture, names, view));
  return {
    body: { ventures: shown.sort(byName) },
    headers: { "Cache-Control": PUBLIC_CACHE_CONTROL },
  };
}

// A visitor with no session, for the store's photo rule: the logo of a venture the feed lists
// loads, unless it is also any person's photo. Members' photos are for the portal only, so a
// venture that links one as its logo shows none.
const VISITOR = { personId: null, accountId: null, notPersonPhoto: true };

// GET /public/ventures/:id/logo: the uploaded logo of a venture the feed lists, else a 404.
export async function getPublicLogo(ctx) {
  const { id } = ctx.params;
  if (!recordIdPattern("ventures").test(id)) throw notFound();
  const venture = await ctx.store.get("ventures", id);
  const photoId = isShown(venture) ? uploadId(venture.logo) : null;
  const photo = photoId ? await ctx.store.photos.get(photoId, VISITOR) : null;
  if (!photo) throw notFound();
  return {
    bytes: photo.bytes,
    contentType: IMAGE_TYPES.has(photo.contentType)
      ? photo.contentType
      : "application/octet-stream",
    cacheControl: PUBLIC_CACHE_CONTROL,
    headers: { "Cross-Origin-Resource-Policy": "same-origin" },
  };
}
