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

  it("take at most 20 uploads a day from a member, and any number from admins", async () => {
    const app = await createTestApp();
    const { cookie } = await app.member();
    const upload = (session) => app.call("POST", "photos", { cookie: session, raw: PNG });
    for (let photo = 0; photo < 20; photo += 1) expect((await upload(cookie)).status).toBe(201);
    const blocked = await upload(cookie);
    expect(blocked.status).toBe(429);
    expect(blocked.headers.get("retry-after")).not.toBeNull();
    const other = await app.member();
    expect((await upload(other.cookie)).status).toBe(201);
    const admin = await app.adminAccount();
    for (let photo = 0; photo < 25; photo += 1) {
      expect((await upload(admin.cookie)).status).toBe(201);
    }
    app.advance(24 * 60 * 60 + 1);
    expect((await upload(cookie)).status).toBe(201);
  });

  it("take at most 10 MB a day from a member", async () => {
    const app = await createTestApp();
    const { cookie } = await app.member();
    const big = Buffer.concat([PNG, Buffer.alloc(LIMITS.maxPhotoBytes - PNG.length)]);
    const upload = () => app.call("POST", "photos", { cookie, raw: big });
    // 1.5 MB each: six fit in 10 MB, the seventh doesn't.
    for (let photo = 0; photo < 6; photo += 1) expect((await upload()).status).toBe(201);
    app.advance(60 * 60);
    const blocked = await upload();
    expect(blocked.status).toBe(429);
    // Room frees up when the first of the day's uploads is a day old.
    expect(Number(blocked.headers.get("retry-after"))).toBe(23 * 60 * 60);
    expect((await app.call("POST", "photos", { cookie, raw: PNG })).status).toBe(201);
    app.advance(23 * 60 * 60);
    expect((await upload()).status).toBe(201);
  });

  it("delete uploads no record uses once they are a day old", async () => {
    const app = await createTestApp();
    const { person, cookie } = await app.member();
    const upload = async () =>
      (await app.call("POST", "photos", { cookie, raw: PNG })).json.photo.slice("upload:".length);
    const [used, logo, onDeleted, unused] = [
      await upload(),
      await upload(),
      await upload(),
      await upload(),
    ];
    await app.call("PATCH", `people/${person.id}`, { cookie, body: { photo: `upload:${used}` } });
    await app.addRecord("ventures", { name: "Logo Co", logo: `upload:${logo}` });
    const gone = await app.addRecord("ventures", { name: "Gone Co", logo: `upload:${onDeleted}` });
    await app.store.softDelete("ventures", gone.id, { actor: "Admin" });

    const status = async (id) => (await app.call("GET", `photos/${id}`, { cookie })).status;
    app.advance(23 * 60 * 60);
    await upload();
    expect(await status(unused)).toBe(200);
    app.advance(2 * 60 * 60);
    const fresh = await upload();
    expect(await status(unused)).toBe(404);
    // Photos in use stay, on deleted records too, so restoring one brings its photo back.
    for (const id of [used, logo, onDeleted, fresh]) expect(await status(id)).toBe(200);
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
