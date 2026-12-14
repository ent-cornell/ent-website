import { randomBytes } from "node:crypto";
import { describe, expect, it } from "vitest";
import { LIMITS } from "../../lib/schema.js";
import { minimal, testDatabase } from "./helpers.js";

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

  it("rotates a password and the session epoch in one transaction", async () => {
    const { store } = db;
    expect(await store.settings.rotatePassword("brother", "scrypt:new", { actor: "Admin" })).toBe(
      1,
    );
    expect(await store.settings.rotatePassword("admin", "scrypt:admin")).toBe(2);
    expect(await store.settings.get()).toMatchObject({
      passwordHash: "scrypt:new",
      adminPasswordHash: "scrypt:admin",
      sessionEpoch: 2,
    });
    // When the epoch can't be bumped, the new hash isn't kept either.
    await db.sql.query(`update settings set value = '"broken"' where key = 'session_epoch'`);
    await expect(store.settings.rotatePassword("brother", "scrypt:lost")).rejects.toMatchObject({
      code: "invalid",
    });
    const { rows } = await db.sql.query(
      "select value #>> '{}' as hash from settings where key = 'password_hash'",
    );
    expect(rows[0].hash).toBe("scrypt:new");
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

  it("drops sign-in entries older than 180 days when it adds one, and keeps the rest", async () => {
    const { store } = db;
    await db.sql.query(
      `insert into audit_log (at, action) values
         (now() - interval '181 days', 'auth.login'),
         (now() - interval '181 days', 'record.update'),
         (now() - interval '179 days', 'auth.google')`,
    );
    await store.audit.append({ action: "record.create" });
    expect(await store.audit.list()).toHaveLength(4);
    await store.audit.append({ action: "auth.login" });
    const actions = (await store.audit.list()).map((entry) => entry.action);
    expect(actions.sort()).toEqual(["auth.google", "auth.login", "record.create", "record.update"]);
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

  it("prunes uploads over a day old that no record uses, deleted records included", async () => {
    const { store } = db;
    const bytes = new Uint8Array([0x89, 0x50, 0x4e, 0x47]);
    const [onPerson, onDeleted, unused, recent] = [photoId(), photoId(), photoId(), photoId()];
    for (const id of [onPerson, onDeleted, unused, recent]) {
      await store.photos.put({ id, contentType: "image/png", bytes });
    }
    await db.sql.query(
      "update photos set created_at = now() - interval '25 hours' where id <> $1",
      [recent],
    );
    await store.create("people", minimal("people", { photo: `upload:${onPerson}` }));
    const venture = await store.create(
      "ventures",
      minimal("ventures", { logo: `upload:${onDeleted}` }),
    );
    await store.softDelete("ventures", venture.id);
    expect(await store.photos.prune()).toBe(1);
    expect(await store.photos.get(unused)).toBeNull();
    for (const id of [onPerson, onDeleted, recent])
      expect(await store.photos.get(id)).not.toBeNull();
    expect(await store.photos.prune()).toBe(0);
  });

  it("gives a viewer who isn't an admin only their uploads and photos they may see", async () => {
    const { store } = db;
    const bytes = new Uint8Array([0x89, 0x50, 0x4e, 0x47]);
    const account = await store.accounts.create({
      googleSub: "g-photos",
      email: "photos@example.com",
      emailVerified: true,
    });
    const [listed, hidden, own, logo, gone, uploaded] = Array.from({ length: 6 }, photoId);
    for (const id of [listed, hidden, own, logo, gone]) {
      await store.photos.put({ id, contentType: "image/png", bytes });
    }
    await store.photos.put({ id: uploaded, contentType: "image/png", bytes });
    await db.sql.query("update photos set created_by_account_id = $1 where id = $2", [
      account.id,
      uploaded,
    ]);
    const self = minimal("people", { photo: `upload:${own}`, hidden: true });
    for (const person of [
      minimal("people", { photo: `upload:${listed}` }),
      minimal("people", { photo: `upload:${hidden}`, hidden: true }),
      self,
    ]) {
      await store.create("people", person);
    }
    await store.create("ventures", minimal("ventures", { logo: `upload:${logo}` }));
    const deleted = await store.create("ventures", minimal("ventures", { logo: `upload:${gone}` }));
    await store.softDelete("ventures", deleted.id);

    const viewer = { personId: self.id, accountId: account.id };
    const shown = async (id, who) => (await store.photos.get(id, who)) !== null;
    expect(
      await Promise.all([listed, hidden, own, logo, gone, uploaded].map((id) => shown(id, viewer))),
    ).toEqual([true, false, true, true, false, true]);
    const brother = { personId: null, accountId: null };
    expect(
      await Promise.all(
        [listed, hidden, own, logo, gone, uploaded].map((id) => shown(id, brother)),
      ),
    ).toEqual([true, false, false, true, false, false]);
    // Without a viewer (an admin), every photo.
    expect(await shown(hidden, null)).toBe(true);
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
      window: expect.stringMatching(/^\d+$/),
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
      window: expect.stringMatching(/^\d+$/),
    });
  });

  it("refunds one hit at a time, never below zero, and clears a key", async () => {
    const { store } = db;
    await store.rateLimit.refund("login:ip3", "0");
    expect(await db.sql.query("select 1 from rate_limits")).toMatchObject({ rowCount: 0 });

    const { window } = await store.rateLimit.hit("login:ip3", options);
    await store.rateLimit.hit("login:ip3", options);
    await store.rateLimit.refund("login:ip3", window);
    expect(await store.rateLimit.hit("login:ip3", options)).toMatchObject({
      allowed: true,
      count: 2,
      window,
    });
    for (let refund = 0; refund < 3; refund += 1) {
      await store.rateLimit.refund("login:ip3", window);
    }
    expect(await store.rateLimit.hit("login:ip3", options)).toMatchObject({ count: 1 });
    await expect(store.rateLimit.refund("login:ip3")).rejects.toMatchObject({ code: "invalid" });

    await store.rateLimit.clear("login:ip3");
    expect(await store.rateLimit.hit("login:ip3", options)).toMatchObject({
      allowed: true,
      count: 1,
    });
  });

  it("refunds only into the window the hit was counted in", async () => {
    const { store } = db;
    const first = await store.rateLimit.hit("login:ip4", options);
    // The window rolls over: the next hit opens a new one, which a late refund must not touch.
    await db.sql.query(
      "update rate_limits set window_start = now() - interval '16 minutes' where key = $1",
      ["login:ip4"],
    );
    const old = (await store.rateLimit.hit("login:ip4", options)).window;
    expect(old).not.toBe(first.window);
    await store.rateLimit.hit("login:ip4", options);
    await store.rateLimit.refund("login:ip4", first.window);
    expect(await store.rateLimit.hit("login:ip4", options)).toMatchObject({ count: 3 });
    await store.rateLimit.refund("login:ip4", old);
    expect(await store.rateLimit.hit("login:ip4", options)).toMatchObject({ count: 3 });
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

  it("deletes rows whose window ended days ago whenever a new window starts", async () => {
    const { store } = db;
    await db.sql.query(
      `insert into rate_limits (key, window_start, count) values
         ('login:old', now() - interval '3 days', 9),
         ('photo:recent', now() - interval '1 day', 9)`,
    );
    await store.rateLimit.hit("login:ip4", options);
    await store.rateLimit.hit("login:ip4", options);
    const { rows } = await db.sql.query("select key from rate_limits order by key");
    expect(rows.map((row) => row.key)).toEqual(["login:ip4", "photo:recent"]);
  });

  it("refuses a bad window or max", async () => {
    const { store } = db;
    await expect(store.rateLimit.hit("k", { windowSeconds: 0, max: 1 })).rejects.toMatchObject({
      code: "invalid",
      details: { field: "windowSeconds" },
    });
    // Rows are kept two days, so a window is a day at most.
    await expect(store.rateLimit.hit("k", { windowSeconds: 86_401, max: 1 })).rejects.toMatchObject(
      { code: "invalid", details: { field: "windowSeconds" } },
    );
    await expect(store.rateLimit.hit("k", { windowSeconds: 60 })).rejects.toMatchObject({
      code: "invalid",
      details: { field: "max" },
    });
  });
});
