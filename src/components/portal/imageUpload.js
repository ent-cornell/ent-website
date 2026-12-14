// Pictures for the photo and logo uploads. A phone photo (often 3 to 6 MB, or HEIC on an
// iPhone) is shrunk in the browser to at most 1200 px on its longest side and saved again as
// WebP (or JPEG where the browser can't make WebP) before it goes to the API, which takes WebP,
// JPEG and PNG up to 1.5 MB. A JPEG is saved again however small it is, which leaves out what
// the camera wrote into it, such as where the photo was taken: the API keeps the bytes it gets,
// and an approved card's photo is public. It is told by its first bytes, since the browser takes
// a file's type from its name and a camera photo can be named .png. Small WebP and PNG files (logos, screenshots) go as
// they are, which keeps a logo's transparency in browsers that can only make JPEG.
const MAX_UPLOAD_BYTES = 1_500_000;
export const MAX_SIDE = 1200;
const SENT_AS_IS = ["image/webp", "image/jpeg", "image/png"];
const HEIC = ["image/heic", "image/heif"];
export const IMAGE_ACCEPT = [...SENT_AS_IS, ...HEIC, ".heic", ".heif"].join(",");

const isHeic = (file) => HEIC.includes(file.type) || /\.hei[cf]$/i.test(file.name ?? "");

const toBlob = (canvas, type, quality) =>
  new Promise((resolve) => canvas.toBlob(resolve, type, quality));

// Whether a file starts the way every JPEG does (FF D8 FF), as the API checks it.
async function jpegBytes(file) {
  try {
    const head = new Uint8Array(await file.slice(0, 3).arrayBuffer());
    return head[0] === 0xff && head[1] === 0xd8 && head[2] === 0xff;
  } catch {
    return false;
  }
}

/** Resolves to the file to upload, or rejects with a message for the member. */
export async function prepareImage(file) {
  const known = SENT_AS_IS.includes(file.type);
  if (!known && !isHeic(file)) throw new Error("Use a photo: JPEG, PNG, WebP or HEIC.");
  const jpeg = file.type === "image/jpeg" || (known && (await jpegBytes(file)));
  if (known && !jpeg && file.size <= MAX_UPLOAD_BYTES) return file;
  let bitmap;
  try {
    bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
  } catch {
    throw new Error("This browser can't open that image. Save it as a JPEG and try again.");
  }
  const scale = Math.min(1, MAX_SIDE / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(bitmap.width * scale));
  canvas.height = Math.max(1, Math.round(bitmap.height * scale));
  canvas.getContext("2d").drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close?.();
  let blob = await toBlob(canvas, "image/webp", 0.85);
  if (blob?.type !== "image/webp") blob = await toBlob(canvas, "image/jpeg", 0.85);
  if (!blob)
    throw new Error("This browser can't open that image. Save it as a JPEG and try again.");
  if (blob.size > MAX_UPLOAD_BYTES) throw new Error("That image is too big even made smaller.");
  const name =
    (file.name ?? "photo").replace(/\.[^.]*$/, "") +
    (blob.type === "image/webp" ? ".webp" : ".jpg");
  return new File([blob], name, { type: blob.type });
}
