import { afterEach, describe, expect, it, vi } from "vitest";
import { clientIp, hashIp } from "../../lib/auth/clientIp.js";
import { HttpError, fromStoreError, isStoreError } from "../../lib/http/errors.js";
import { readBytes, readJson } from "../../lib/http/request.js";
import { errorBody } from "../../lib/http/response.js";
import { LIMITS } from "../../lib/schema.js";
import { SITE_ORIGIN, createTestApp } from "../helpers/app.js";
import { StoreError } from "../../lib/store/errors.js";

afterEach(() => {
  vi.restoreAllMocks();
});

describe("X-ENT-Portal header", () => {
  it("is required on API requests", async () => {
    const app = await createTestApp();
    const { cookie } = await app.member();
    const result = await app.call("GET", "people", { cookie, headers: { "X-ENT-Portal": null } });
    expect(result.status).toBe(403);
    expect(result.json.error.code).toBe("forbidden");
    const wrong = await app.call("GET", "people", { cookie, headers: { "X-ENT-Portal": "yes" } });
    expect(wrong.status).toBe(403);
  });

  it("is required on writes even with a valid session", async () => {
    const app = await createTestApp();
    const { cookie } = await app.member();
    const result = await app.call("POST", "ventures", {
      cookie,
      body: { name: "Acme" },
      headers: { "X-ENT-Portal": null },
    });
    expect(result.status).toBe(403);
    expect(await app.store.list("ventures")).toEqual([]);
  });

  it("is not needed for GET /health", async () => {
    const app = await createTestApp();
    const result = await app.call("GET", "health", { headers: { "X-ENT-Portal": null } });
    expect(result.status).toBe(200);
    expect(result.json).toEqual({ ok: true, db: true });
  });

  it("is not needed for GET /photos/:id, which an <img> loads", async () => {
    const app = await createTestApp();
    const { cookie } = await app.member();
    await app.store.photos.put({
      id: "AAAAAAAAAAAAAAAAAAAAAA",
      contentType: "image/png",
      bytes: Buffer.from([0x89, 0x50, 0x4e, 0x47, 1, 2, 3]),
      createdBy: "Seed",
    });
    await app.addPerson({ photo: "upload:AAAAAAAAAAAAAAAAAAAAAA" });
    const result = await app.call("GET", "photos/AAAAAAAAAAAAAAAAAAAAAA", {
      cookie,
      headers: { "X-ENT-Portal": null },
    });
    expect(result.status).toBe(200);
    expect(result.headers.get("content-type")).toBe("image/png");
  });
});

describe("Origin on writes", () => {
  it("accepts the site's origins and requests without Origin", async () => {
    const app = await createTestApp();
    const { cookie } = await app.member();
    for (const [index, origin] of [SITE_ORIGIN, "https://entcornell.com", undefined].entries()) {
      const headers = origin ? { Origin: origin } : {};
      const body = { name: `Venture ${index}` };
      const result = await app.call("POST", "ventures", { cookie, headers, body });
      expect(result.status).toBe(201);
    }
  });

  it("refuses any other origin", async () => {
    const app = await createTestApp();
    const { cookie } = await app.member();
    const result = await app.call("POST", "ventures", {
      cookie,
      headers: { Origin: "https://evil.example" },
      body: { name: "A" },
    });
    expect(result.status).toBe(403);
    expect(result.json.error.code).toBe("forbidden");
  });

  it("allows the local dev origins only off Vercel", async () => {
    const local = await createTestApp();
    const localMember = await local.member();
    const headers = { Origin: "http://localhost:3000" };
    const body = { name: "A" };
    const allowed = await local.call("POST", "ventures", {
      cookie: localMember.cookie,
      headers,
      body,
    });
    expect(allowed.status).toBe(201);

    const vercel = await createTestApp({ env: { VERCEL: "1" } });
    const vercelMember = await vercel.member();
    const refused = await vercel.call("POST", "ventures", {
      cookie: vercelMember.cookie,
      headers,
      body,
    });
    expect(refused.status).toBe(403);
  });

  it("uses PORTAL_ALLOWED_ORIGINS when set", async () => {
    const app = await createTestApp({
      env: { VERCEL: "1", PORTAL_ALLOWED_ORIGINS: "https://preview.example/, https://b.example" },
    });
    const { cookie } = await app.member();
    const ok = await app.call("POST", "ventures", {
      cookie,
      headers: { Origin: "https://preview.example" },
      body: { name: "A" },
    });
    expect(ok.status).toBe(201);
    const site = await app.call("POST", "ventures", {
      cookie,
      headers: { Origin: SITE_ORIGIN },
      body: { name: "A" },
    });
    expect(site.status).toBe(403);
  });

  it("is not checked on reads", async () => {
    const app = await createTestApp();
    const { cookie } = await app.member();
    const result = await app.call("GET", "ventures", {
      cookie,
      headers: { Origin: "https://evil.example" },
    });
    expect(result.status).toBe(200);
  });
});

describe("request bodies", () => {
  it("refuses JSON bodies without application/json", async () => {
    const app = await createTestApp();
    const { cookie } = await app.member();
    const result = await app.call("POST", "ventures", {
      cookie,
      raw: JSON.stringify({ name: "A" }),
      headers: { "Content-Type": "text/plain" },
    });
    expect(result.status).toBe(415);
    expect(result.json.error.code).toBe("unsupported_media_type");
  });

  it("accepts application/json with a charset", async () => {
    const app = await createTestApp();
    const { cookie } = await app.member();
    const result = await app.call("POST", "ventures", {
      cookie,
      raw: JSON.stringify({ name: "A" }),
      headers: { "Content-Type": "application/json; charset=utf-8" },
    });
    expect(result.status).toBe(201);
  });

  it("refuses broken JSON and bodies that aren't objects", async () => {
    const app = await createTestApp();
    const { cookie } = await app.member();
    const broken = await app.call("POST", "ventures", {
      cookie,
      raw: "{nope",
      headers: { "Content-Type": "application/json" },
    });
    expect(broken.status).toBe(400);
    expect(broken.json.error.code).toBe("invalid");
    const list = await app.call("POST", "ventures", { cookie, body: [{ name: "A" }] });
    expect(list.status).toBe(400);
  });

  it("refuses JSON over 256 KB with 413", async () => {
    const app = await createTestApp();
    const { cookie } = await app.member();
    const result = await app.call("POST", "ventures", {
      cookie,
      body: { name: "A", description: "x".repeat(LIMITS.maxBodyBytes) },
    });
    expect(result.status).toBe(413);
    expect(result.json.error.code).toBe("too_large");
  });

  it("counts streamed bytes when Content-Length is missing or lies", async () => {
    const chunks = [new Uint8Array(600), new Uint8Array(600)];
    const stream = new ReadableStream({
      pull(controller) {
        if (chunks.length > 0) controller.enqueue(chunks.shift());
        else controller.close();
      },
    });
    const request = new Request("https://portal.test/x", {
      method: "POST",
      body: stream,
      duplex: "half",
      headers: { "Content-Length": "10" },
    });
    await expect(readBytes(request, 1000)).rejects.toMatchObject({ status: 413 });
  });

  it("reads an empty body as {} with or without a content type", async () => {
    const empty = new Request("https://portal.test/x", { method: "POST" });
    expect(await readJson(empty, 100)).toEqual({});
  });

  it("refuses a non-empty body without a content type", async () => {
    const request = new Request("https://portal.test/x", { method: "POST", body: "{}" });
    request.headers.delete("content-type");
    await expect(readJson(request, 100)).rejects.toMatchObject({ status: 415 });
  });
});

describe("responses", () => {
  it("carry the security headers", async () => {
    const app = await createTestApp();
    const { cookie } = await app.member();
    for (const result of [
      await app.call("GET", "people", { cookie }),
      await app.call("GET", "nothing"),
    ]) {
      expect(result.headers.get("cache-control")).toBe("no-store");
      expect(result.headers.get("x-content-type-options")).toBe("nosniff");
      expect(result.headers.get("referrer-policy")).toBe("same-origin");
      expect(result.headers.get("content-security-policy")).toBe(
        "default-src 'none'; frame-ancestors 'none'",
      );
      expect(result.headers.get("content-type")).toBe("application/json; charset=utf-8");
    }
  });

  it("report errors as { error: { code, message, fields? } }", async () => {
    const app = await createTestApp();
    const { cookie } = await app.member();
    const result = await app.call("POST", "ventures", { cookie, body: { stage: "nope" } });
    expect(result.status).toBe(400);
    expect(result.json).toEqual({
      error: {
        code: "invalid",
        message: "Check the highlighted fields.",
        fields: { stage: "not one of the options", name: "required" },
      },
    });
  });

  it("leave fields out of errors that have none", () => {
    expect(errorBody(new HttpError(404, "not_found", "Not found."))).toEqual({
      error: { code: "not_found", message: "Not found." },
    });
  });

  it("hide unexpected errors behind server_error and log codes only", async () => {
    const errors = vi.spyOn(console, "error").mockImplementation(() => {});
    const app = await createTestApp();
    const { cookie } = await app.member();
    vi.spyOn(app.store, "list").mockRejectedValue(new Error("connection reset with secret=abc"));
    const result = await app.call("GET", "people", { cookie, headers: { "X-Secret": "s3cret" } });
    expect(result.status).toBe(500);
    expect(result.json.error).toEqual({
      code: "server_error",
      message: "Something went wrong on our side. Try again later.",
    });
    const logged = errors.mock.calls.flat().join("\n");
    expect(logged).toMatch(/GET :collection 500 \d+ms Error/);
    expect(logged).not.toContain("secret=abc");
    expect(logged).not.toContain("s3cret");
  });
});

describe("configuration", () => {
  it("answers 500 on Vercel when a required variable is missing, naming only the variable", async () => {
    const errors = vi.spyOn(console, "error").mockImplementation(() => {});
    const app = await createTestApp({
      env: { VERCEL: "1", PORTAL_SESSION_SECRET: undefined, DATABASE_URL: undefined },
    });
    const result = await app.call("GET", "auth/session");
    expect(result.status).toBe(500);
    expect(result.json.error.code).toBe("server_error");
    const logged = errors.mock.calls.flat().join("\n");
    expect(logged).toContain("PORTAL_SESSION_SECRET");
    expect(logged).toContain("DATABASE_URL");
    expect(logged).not.toContain("scrypt:");
  });

  it("still answers /health, reporting not ok", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const app = await createTestApp({ env: { VERCEL: "1", PORTAL_PASSWORD_HASH: undefined } });
    const result = await app.call("GET", "health");
    expect(result.status).toBe(503);
    expect(result.json).toEqual({ ok: false, db: false });
  });
});

describe("GET /health", () => {
  it("answers 200 when the database answers with the newest migration", async () => {
    const app = await createTestApp();
    const result = await app.call("GET", "health");
    expect(result.status).toBe(200);
    expect(result.json).toEqual({ ok: true, db: true });
  });

  it("answers 503 without throwing when the database is down", async () => {
    const app = await createTestApp({
      getStore: async () => {
        throw new Error("ECONNREFUSED");
      },
    });
    const result = await app.call("GET", "health");
    expect(result.status).toBe(503);
    expect(result.json).toEqual({ ok: true, db: false });
  });

  it("reports db false when ping fails", async () => {
    const app = await createTestApp();
    vi.spyOn(app.store, "ping").mockRejectedValue(new Error("timeout"));
    const result = await app.call("GET", "health");
    expect(result.status).toBe(503);
    expect(result.json).toEqual({ ok: true, db: false });
  });

  it("reports db false while the newest migration has not run", async () => {
    const app = await createTestApp();
    vi.spyOn(app.store, "ping").mockResolvedValue({ ok: false, serverTime: null });
    const result = await app.call("GET", "health");
    expect(result.status).toBe(503);
    expect(result.json).toEqual({ ok: true, db: false });
  });
});

describe("client IP", () => {
  const headers = (entries) => new Headers(entries);

  it("reads x-real-ip, then x-vercel-forwarded-for, then the first x-forwarded-for", () => {
    expect(clientIp(headers({ "x-real-ip": "1.1.1.1", "x-forwarded-for": "2.2.2.2" }))).toBe(
      "1.1.1.1",
    );
    expect(clientIp(headers({ "x-vercel-forwarded-for": "3.3.3.3, 4.4.4.4" }))).toBe("3.3.3.3");
    expect(clientIp(headers({ "x-forwarded-for": " 5.5.5.5 , 6.6.6.6" }))).toBe("5.5.5.5");
    expect(clientIp(headers({}))).toBe("local");
  });

  it("ignores headers a client can forge", () => {
    const forged = headers({
      "cf-connecting-ip": "9.9.9.9",
      "true-client-ip": "9.9.9.9",
      "x-client-ip": "9.9.9.9",
      "x-vercel-is-internal-rewrite": "1",
    });
    expect(clientIp(forged)).toBe("local");
  });

  it("stores only a keyed 32-character hash", () => {
    const hash = hashIp("secret", "1.1.1.1");
    expect(hash).toMatch(/^[0-9a-f]{32}$/);
    expect(hash).not.toBe(hashIp("other secret", "1.1.1.1"));
  });

  it("hashes an IPv6 address by its /64, and an IPv4-mapped one as IPv4", () => {
    const network = hashIp("secret", "2001:db8:1:2::1");
    for (const same of [
      "2001:db8:1:2::ffff",
      "2001:0DB8:0001:0002:abcd:0:0:9",
      "[2001:db8:1:2::7]",
    ]) {
      expect(hashIp("secret", same)).toBe(network);
    }
    expect(hashIp("secret", "2001:db8:1:3::1")).not.toBe(network);
    expect(hashIp("secret", "fe80::1%en0")).toBe(hashIp("secret", "fe80::2"));
    expect(hashIp("secret", "::ffff:203.0.113.7")).toBe(hashIp("secret", "203.0.113.7"));
    expect(hashIp("secret", "203.0.113.7")).not.toBe(hashIp("secret", "203.0.113.8"));
    expect(hashIp("secret", "local")).toMatch(/^[0-9a-f]{32}$/);
  });
});

describe("store errors", () => {
  it("are recognised by code and mapped to API errors", () => {
    const cases = [
      [new StoreError("not_found"), 404, "not_found", null],
      [
        new StoreError("version_conflict", "x", { currentVersion: 3 }),
        409,
        "version_conflict",
        null,
      ],
      [
        new StoreError("conflict", "x", { field: "email" }),
        409,
        "conflict",
        { email: "already used" },
      ],
      [
        new StoreError("invalid_ref", "x", { field: "founderIds", ids: ["p_x"] }),
        400,
        "invalid",
        { founderIds: "unknown or deleted record" },
      ],
      [
        new StoreError("lineage_cycle", "x", { field: "bigId" }),
        400,
        "invalid",
        { bigId: "would make a loop" },
      ],
      [
        new StoreError("invalid", "x", { field: "maxUses" }),
        400,
        "invalid",
        { maxUses: "invalid" },
      ],
      [
        new StoreError("invalid", "x", { fields: ["name", "status"], reason: "required" }),
        400,
        "invalid",
        { name: "required", status: "required" },
      ],
      [
        new StoreError("invalid", "x", {
          collection: "people",
          id: "p_aaaaaaaaaa",
          field: "bigId",
          reason: "lineage_cycle",
        }),
        400,
        "invalid",
        { "people.p_aaaaaaaaaa.bigId": "would make a loop" },
      ],
      [
        new StoreError("invalid", "x", { collection: "ventures", reason: "too_many" }),
        400,
        "invalid",
        { ventures: "invalid" },
      ],
      [new StoreError("invalid", "x", { reason: "empty" }), 400, "invalid", null],
    ];
    for (const [error, status, code, fields] of cases) {
      expect(isStoreError(error)).toBe(true);
      const mapped = fromStoreError(error);
      expect([mapped.status, mapped.code, mapped.fields]).toEqual([status, code, fields]);
    }
  });

  it("are not confused with API errors or plain errors", () => {
    expect(isStoreError(new HttpError(404, "not_found", "x"))).toBe(false);
    expect(isStoreError(new Error("boom"))).toBe(false);
    expect(isStoreError({ code: "conflict" })).toBe(false);
  });
});
