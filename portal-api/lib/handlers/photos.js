// Uploaded photos and logos: POST /photos (members and admins) and GET /photos/:id. A member
// uploads at most 20 photos and 10 MB a day, and an upload no record links to is deleted after
// a day, so storage only grows with photos the portal shows.
import { isAdmin } from "../access.js";
import { RATE_LIMITS, takeAttempt } from "../auth/rateLimit.js";
import { invalid, notFound, rateLimited, unsupportedMediaType } from "../http/errors.js";
import { PHOTO_ID, newPhotoId } from "../ids.js";

const IMAGE_TYPES = new Set(["image/webp", "image/jpeg", "image/png"]);
const MAX_MEMBER_BYTES_PER_DAY = 10 * 1024 * 1024;
const DAY_MS = 24 * 60 * 60 * 1000;

// A member's uploads count against both daily limits; admins upload headshots in batches.
async function checkMemberQuota(ctx, size) {
  const accountId = ctx.principal.account?.id;
  const uploader = accountId ?? ctx.principal.kind;
  await takeAttempt(ctx.store, `photo:${uploader}`, RATE_LIMITS.photoUploadsPerUploader);
  if (!accountId) return;
  const { bytes, oldestAt } = await ctx.store.photos.recentUploads(accountId);
  if (bytes + size <= MAX_MEMBER_BYTES_PER_DAY) return;
  const frees = oldestAt ? new Date(oldestAt).getTime() + DAY_MS - ctx.now().getTime() : DAY_MS;
  throw rateLimited(Math.max(1, Math.ceil(frees / 1000)));
}

function startsWith(bytes, signature, offset = 0) {
  return (
    bytes.length >= offset + signature.length &&
    signature.every((byte, index) => bytes[offset + index] === byte)
  );
}

// The image type from the file's first bytes. The client's Content-Type is never trusted: a
// file that claims to be an image but isn't must not be served back as one.
export function sniffImageType(bytes) {
  const riff = [0x52, 0x49, 0x46, 0x46];
  const webp = [0x57, 0x45, 0x42, 0x50];
  if (startsWith(bytes, riff) && startsWith(bytes, webp, 8)) return "image/webp";
  if (startsWith(bytes, [0xff, 0xd8, 0xff])) return "image/jpeg";
  if (startsWith(bytes, [0x89, 0x50, 0x4e, 0x47])) return "image/png";
  return null;
}

// POST /photos with the image bytes as the body → 201 { photo: "upload:<id>" }
export async function uploadPhoto(ctx) {
  const bytes = ctx.body;
  if (bytes.length === 0) throw invalid("Send the image as the request body.");
  const contentType = sniffImageType(bytes);
  if (!contentType) throw unsupportedMediaType("Upload a WebP, JPEG or PNG image.");
  if (!isAdmin(ctx.principal)) await checkMemberQuota(ctx, bytes.length);
  await ctx.store.photos.prune();
  const id = newPhotoId();
  await ctx.store.photos.put({
    id,
    contentType,
    bytes,
    createdBy: ctx.principal.actor,
    createdByAccountId: ctx.principal.account?.id ?? null,
  });
  await ctx.audit("photo.upload", { details: { photoId: id, contentType, size: bytes.length } });
  return { status: 201, body: { photo: `upload:${id}` } };
}

// GET /photos/:id: the image, cached by the browser for a day (ids never change content).
// Everyone but admins gets only a photo a record they may see uses, or one they uploaded
// themselves (a new photo, before its record is saved), so a hidden member's photo is a 404
// like an unknown id.
export async function getPhoto(ctx) {
  const { id } = ctx.params;
  if (!PHOTO_ID.test(id)) throw notFound();
  const { account } = ctx.principal;
  const viewer = isAdmin(ctx.principal)
    ? null
    : { personId: account?.personId ?? null, accountId: account?.id ?? null };
  const photo = await ctx.store.photos.get(id, viewer);
  if (!photo) throw notFound();
  return {
    bytes: photo.bytes,
    contentType: IMAGE_TYPES.has(photo.contentType)
      ? photo.contentType
      : "application/octet-stream",
    cacheControl: "private, max-age=86400",
    headers: { "Cross-Origin-Resource-Policy": "same-origin" },
  };
}
