import { describe, expect, it } from "vitest";
import { sniffImageType } from "../../lib/handlers/photos.js";
import { LIMITS } from "../../lib/schema.js";
import { createTestApp } from "../helpers/app.js";

const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13]);
const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 16, 0x4a, 0x46]);
const WEBP = Buffer.concat([
  Buffer.from("RIFF"),
  Buffer.from([36, 0, 0, 0]),
  Buffer.from("WEBPVP8 "),
]);

describe("sniffImageType", () => {
  it("reads the type from magic bytes", () => {
    expect(sniffImageType(PNG)).toBe("image/png");
    expect(sniffImageType(JPEG)).toBe("image/jpeg");
    expect(sniffImageType(WEBP)).toBe("image/webp");
  });

  it("refuses everything else, including look-alikes", () => {
    const riffWave = Buffer.concat([
      Buffer.from("RIFF"),
      Buffer.from([36, 0, 0, 0]),
      Buffer.from("WAVE"),
    ]);
    for (const bytes of [
      Buffer.from("<svg xmlns='http://www.w3.org/2000/svg'/>"),
      Buffer.from("GIF89a"),
      Buffer.from("RIFF"),
      riffWave,
      Buffer.from([0xff, 0xd8]),
      Buffer.alloc(0),
    ]) {
      expect(sniffImageType(bytes)).toBeNull();
    }
  });
});

describe("POST /photos", () => {
  it("stores an image under a new upload id, whatever Content-Type the client claims", async () => {
    const app = await createTestApp();
    const { cookie } = await app.member();
    const result = await app.call("POST", "photos", {
      cookie,
      raw: JPEG,
      headers: { "Content-Type": "image/png" },
    });
    expect(result.status).toBe(201);
    expect(result.json.photo).toMatch(/^upload:[A-Za-z0-9_-]{22}$/);
    const id = result.json.photo.slice("upload:".length);
    const photo = await app.call("GET", `photos/${id}`, { cookie });
    expect(photo.status).toBe(200);
    expect(photo.headers.get("content-type")).toBe("image/jpeg");
    expect(photo.headers.get("cache-control")).toBe("private, max-age=86400");
    expect(photo.headers.get("x-content-type-options")).toBe("nosniff");
    expect(photo.headers.get("content-security-policy")).toBeNull();
    expect(photo.bytes.equals(JPEG)).toBe(true);
  });

  it("refuses files that aren't WebP, JPEG or PNG", async () => {
    const app = await createTestApp();
    const { cookie } = await app.member();
    const result = await app.call("POST", "photos", {
      cookie,
      raw: Buffer.from("<svg onload='alert(1)'/>"),
      headers: { "Content-Type": "image/png" },
    });
    expect(result.status).toBe(415);
    expect(result.json.error.code).toBe("unsupported_media_type");
    const empty = await app.call("POST", "photos", { cookie, raw: Buffer.alloc(0) });
    expect(empty.status).toBe(400);
  });

  it("refuses images over 1.5 MB with 413", async () => {
    const app = await createTestApp();
    const { cookie } = await app.member();
    const big = Buffer.concat([PNG, Buffer.alloc(LIMITS.maxPhotoBytes)]);
    const result = await app.call("POST", "photos", { cookie, raw: big });
    expect(result.status).toBe(413);
    expect(result.json.error.code).toBe("too_large");
  });

  it("are audited with the photo id, never the bytes", async () => {
    const app = await createTestApp();
    const { cookie } = await app.member();
    const result = await app.call("POST", "photos", { cookie, raw: PNG });
    const [entry] = await app.store.audit.list({ limit: 1 });
    expect(entry).toMatchObject({
      action: "photo.upload",
      details: { photoId: result.json.photo.slice(7), contentType: "image/png", size: PNG.length },
    });
  });
});

describe("GET /photos/:id", () => {
  it("answers 404 for unknown or malformed ids", async () => {
    const app = await createTestApp();
    const { cookie } = await app.member();
    for (const id of ["AAAAAAAAAAAAAAAAAAAAAA", "short", "AAAAAAAAAAAAAAAAAAAAA%2F"]) {
      expect((await app.call("GET", `photos/${id}`, { cookie })).status).toBe(404);
    }
  });

  it("needs a session", async () => {
    const app = await createTestApp();
    const result = await app.call("GET", "photos/AAAAAAAAAAAAAAAAAAAAAA", {
      headers: { "X-ENT-Portal": null },
    });
    expect(result.status).toBe(401);
  });
});
