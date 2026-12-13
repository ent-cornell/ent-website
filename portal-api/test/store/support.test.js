import { randomBytes } from "node:crypto";
import { describe, expect, it } from "vitest";
import { LIMITS } from "../../lib/schema.js";
import { testDatabase } from "./helpers.js";

const db = testDatabase();

const photoId = () => randomBytes(16).toString("base64url");

describe("ping", () => {
  it("reports the database clock", async () => {
    const result = await db.store.ping();
    expect(result.ok).toBe(true);
    expect(Math.abs(Date.parse(result.serverTime) - Date.now())).toBeLessThan(60_000);
  });
});

describe("settings", () => {
  it("starts from the defaults", async () => {
    expect(await db.store.settings.get()).toEqual({
      announcement: null,
      passwordHash: null,
      adminPasswordHash: null,
      sessionEpoch: 0,
    });
  });

  it("sets and clears values", async () => {
    const { store } = db;
    const hash = "scrypt:16384:8:1:c2FsdA:aGFzaA";
    const updated = await store.settings.set(
      { announcement: "Chapter meeting moved to 7pm", passwordHash: hash },
      { actor: "Admin" },
    );
    expect(updated).toMatchObject({
      announcement: "Chapter meeting moved to 7pm",
      passwordHash: hash,
    });
    expect(await store.settings.get()).toEqual(updated);
    const { rows } = await db.sql.query(
      "select updated_by from settings where key = 'announcement'",
    );
    expect(rows[0].updated_by).toBe("Admin");

    const cleared = await store.settings.set({ announcement: "", passwordHash: null });
    expect(cleared).toMatchObject({ announcement: null, passwordHash: null });
  });

  it("refuses unknown keys and wrong types", async () => {
    const { store } = db;
    await expect(store.settings.set({ theme: "dark" })).rejects.toMatchObject({
      code: "invalid",
      details: { fields: ["theme"] },
    });
    await expect(store.settings.set({ sessionEpoch: -1 })).rejects.toMatchObject({
      code: "invalid",
      details: { field: "sessionEpoch" },
    });
    await expect(store.settings.set({ announcement: 42 })).rejects.toMatchObject({
      code: "invalid",
      details: { field: "announcement" },
    });
  });

  it("bumps the session epoch atomically", async () => {
    const { store } = db;
    expect(await store.settings.bumpEpoch()).toBe(1);
    expect(await store.settings.bumpEpoch({ actor: "Admin" })).toBe(2);
    const bumps = await Promise.all(Array.from({ length: 5 }, () => store.settings.bumpEpoch()));
    expect(bumps.sort((a, b) => a - b)).toEqual([3, 4, 5, 6, 7]);
    expect((await store.settings.get()).sessionEpoch).toBe(7);
  });
});

describe("audit", () => {
  it("appends entries and lists them newest first, with a limit and paging", async () => {
    const { store } = db;
    const appended = [];
    for (const action of ["login", "create", "update", "delete", "restore"]) {
      appended.push(
        await store.audit.append({
          actor: "Ada Example",
          accountId: "a_k3x9m2q7wd",
          role: "member",
          action,
          collection: "people",
          recordId: "p_k3x9m2q7wd",
          ipHash: "0123456789abcdef0123456789abcdef",
          details: { changed: ["headline", "bio"] },
        }),
      );
    }
    expect(appended[0]).toMatchObject({
      id: 1,
      action: "login",
      details: { changed: ["headline", "bio"] },
    });
    expect(appended[0].at).toEqual(expect.any(String));

    const latest = await store.audit.list({ limit: 3 });
    expect(latest.map((entry) => entry.action)).toEqual(["restore", "delete", "update"]);
    const older = await store.audit.list({ limit: 3, beforeId: latest.at(-1).id });
    expect(older.map((entry) => entry.action)).toEqual(["create", "login"]);
    expect(await store.audit.list()).toHaveLength(5);
  });

  it("keeps the limit between 1 and 1000", async () => {
    const { store } = db;
    for (let index = 0; index < 3; index += 1) await store.audit.append({ action: "login" });
    expect(await store.audit.list({ limit: 0 })).toHaveLength(3);
    expect(await store.audit.list({ limit: -5 })).toHaveLength(1);
    expect(await store.audit.list({ limit: 100_000 })).toHaveLength(3);
  });

  it("needs an action and refuses unknown fields", async () => {
    const { store } = db;
    await expect(store.audit.append({ actor: "x" })).rejects.toMatchObject({
      code: "invalid",
      details: { field: "action" },
    });
    await expect(store.audit.append({ action: "login", ip: "1.2.3.4" })).rejects.toMatchObject({
      code: "invalid",
      details: { fields: ["ip"] },
    });
    await expect(store.audit.list({ beforeId: "abc" })).rejects.toMatchObject({ code: "invalid" });
  });
});

describe("photos", () => {
  it("stores bytes and returns them with their type", async () => {
    const { store } = db;
    const id = photoId();
    const bytes = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]);
    expect(
      await store.photos.put({ id, contentType: "image/png", bytes, createdBy: "Ada" }),
    ).toEqual({
      id,
      contentType: "image/png",
      size: bytes.length,
    });
    const photo = await store.photos.get(id);
    expect(photo.contentType).toBe("image/png");
    expect(Buffer.compare(photo.bytes, bytes)).toBe(0);
    expect(await store.photos.get(photoId())).toBeNull();

    // What request.arrayBuffer() gives the API.
    const fromArrayBuffer = photoId();
    const arrayBuffer = new Uint8Array([0x52, 0x49, 0x46, 0x46]).buffer;
    await store.photos.put({ id: fromArrayBuffer, contentType: "image/webp", bytes: arrayBuffer });
    expect((await store.photos.get(fromArrayBuffer)).bytes).toEqual(Buffer.from(arrayBuffer));
  });

  it("refuses bad ids, types, sizes and duplicates", async () => {
    const { store } = db;
    const bytes = new Uint8Array([1, 2, 3]);
    const id = photoId();
    await store.photos.put({ id, contentType: "image/jpeg", bytes });
    const bad = [
      [{ id: "short", contentType: "image/jpeg", bytes }, "invalid", { field: "id" }],
      [{ id: photoId(), contentType: "image/gif", bytes }, "invalid", { field: "contentType" }],
      [
        { id: photoId(), contentType: "image/png", bytes: new Uint8Array() },
        "invalid",
        { field: "bytes" },
      ],
      [
        {
          id: photoId(),
          contentType: "image/png",
          bytes: new Uint8Array(LIMITS.maxPhotoBytes + 1),
        },
        "invalid",
        { field: "bytes", reason: "size" },
      ],
      [
        { id: photoId(), contentType: "image/png", bytes: "not bytes" },
        "invalid",
        { field: "bytes" },
      ],
      [{ id, contentType: "image/jpeg", bytes }, "conflict", { field: "id" }],
    ];
    for (const [input, code, details] of bad) {
      await expect(store.photos.put(input)).rejects.toMatchObject({ code, details });
    }
  });
});

describe("rateLimit", () => {
  const options = { windowSeconds: 900, max: 2 };

  it("allows up to max hits per window, then blocks until the window ends", async () => {
    const { store } = db;
    expect(await store.rateLimit.hit("login:ip1", options)).toEqual({
      allowed: true,
      count: 1,
      retryAfterSeconds: 0,
    });
    expect(await store.rateLimit.hit("login:ip1", options)).toMatchObject({
      allowed: true,
      count: 2,
    });
    const blocked = await store.rateLimit.hit("login:ip1", options);
    expect(blocked).toMatchObject({ allowed: false, count: 3 });
    expect(blocked.retryAfterSeconds).toBeGreaterThan(890);
    expect(blocked.retryAfterSeconds).toBeLessThanOrEqual(900);
    expect(await store.rateLimit.hit("login:ip2", options)).toMatchObject({
      allowed: true,
      count: 1,
    });

    // Fast-forward: the window started 16 minutes ago, so the next hit opens a new one.
    await db.sql.query(
      "update rate_limits set window_start = now() - interval '16 minutes' where key = $1",
      ["login:ip1"],
    );
    expect(await store.rateLimit.hit("login:ip1", options)).toEqual({
      allowed: true,
      count: 1,
      retryAfterSeconds: 0,
    });
  });

  it("peeks without counting and clears a key", async () => {
    const { store } = db;
    expect(await store.rateLimit.peek("login:ip3", options)).toEqual({
      allowed: true,
      count: 0,
      retryAfterSeconds: 0,
    });
    await store.rateLimit.hit("login:ip3", options);
    expect(await store.rateLimit.peek("login:ip3", options)).toMatchObject({
      allowed: true,
      count: 1,
    });
    await store.rateLimit.hit("login:ip3", options);
    const full = await store.rateLimit.peek("login:ip3", options);
    expect(full).toMatchObject({ allowed: false, count: 2 });
    expect(full.retryAfterSeconds).toBeGreaterThan(0);
    expect(await store.rateLimit.peek("login:ip3", options)).toMatchObject({ count: 2 });

    await store.rateLimit.clear("login:ip3");
    expect(await store.rateLimit.hit("login:ip3", options)).toMatchObject({
      allowed: true,
      count: 1,
    });
  });

  it("counts every concurrent hit once", async () => {
    const { store } = db;
    const results = await Promise.all(
      Array.from({ length: 8 }, () =>
        store.rateLimit.hit("login:all", { windowSeconds: 60, max: 5 }),
      ),
    );
    expect(results.map((result) => result.count).sort((a, b) => a - b)).toEqual([
      1, 2, 3, 4, 5, 6, 7, 8,
    ]);
    expect(results.filter((result) => result.allowed)).toHaveLength(5);
  });

  it("refuses a bad window or max", async () => {
    const { store } = db;
    await expect(store.rateLimit.hit("k", { windowSeconds: 0, max: 1 })).rejects.toMatchObject({
      code: "invalid",
      details: { field: "windowSeconds" },
    });
    await expect(store.rateLimit.hit("k", { windowSeconds: 60 })).rejects.toMatchObject({
      code: "invalid",
      details: { field: "max" },
    });
  });
});
