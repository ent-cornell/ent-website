// The two ways requests come in: the Vercel function (api/router.js behind vercel.json's
// rewrites) and the local dev server (server.js). Neither test reaches the store.
import { readFile } from "node:fs/promises";
import { afterEach, describe, expect, it, vi } from "vitest";
import * as router from "../../api/router.js";
import { createDevServer } from "../../server.js";

afterEach(() => {
  vi.restoreAllMocks();
});

describe("vercel.json", () => {
  it("rewrites /api/portal/* to the router function with __route", async () => {
    const config = JSON.parse(
      await readFile(new URL("../../vercel.json", import.meta.url), "utf8"),
    );
    expect(config.rewrites).toEqual([
      { source: "/api/portal/:path*", destination: "/api/router?__route=:path*" },
      { source: "/api/portal/", destination: "/api/router?__route=" },
    ]);
  });
});

describe("api/router.js", () => {
  it("exports a Web handler per method", () => {
    const methods = ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"];
    expect(Object.keys(router).sort()).toEqual([...methods].sort());
    for (const method of methods) expect(router[method]).toBeTypeOf("function");
  });

  it("routes rewritten requests through the shared pipeline", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    vi.spyOn(console, "error").mockImplementation(() => {});
    const options = await router.OPTIONS(
      new Request("https://www.entcornell.com/api/router?__route=people", { method: "OPTIONS" }),
    );
    expect(options.status).toBe(204);
    expect(options.headers.get("allow")).toBe("GET, POST, OPTIONS");
    const missing = await router.GET(
      new Request("https://www.entcornell.com/api/router?__route=nowhere", {
        headers: { "X-ENT-Portal": "1" },
      }),
    );
    expect(missing.status).toBe(404);
    expect(await missing.json()).toMatchObject({ error: { code: "not_found" } });
  });
});

describe("the dev server", () => {
  async function start(handle) {
    const server = createDevServer(handle);
    await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
    const { port } = server.address();
    return {
      base: `http://127.0.0.1:${port}`,
      close: () => new Promise((resolve) => server.close(resolve)),
    };
  }

  it("forwards /api/portal/* as a Web Request and sends every cookie back", async () => {
    const seen = [];
    const { base, close } = await start(async (request) => {
      seen.push({
        method: request.method,
        url: request.url,
        header: request.headers.get("x-ent-portal"),
        body: await request.text(),
      });
      const headers = new Headers({ "Content-Type": "application/json" });
      headers.append("Set-Cookie", "a=1; Path=/api/portal");
      headers.append("Set-Cookie", "b=2; Path=/api/portal");
      return new Response(JSON.stringify({ ok: true }), { status: 201, headers });
    });
    try {
      const response = await fetch(`${base}/api/portal/ventures?x=1`, {
        method: "POST",
        headers: { "X-ENT-Portal": "1", "Content-Type": "application/json" },
        body: JSON.stringify({ name: "Acme" }),
      });
      expect(response.status).toBe(201);
      expect(await response.json()).toEqual({ ok: true });
      expect(response.headers.getSetCookie()).toEqual([
        "a=1; Path=/api/portal",
        "b=2; Path=/api/portal",
      ]);
      expect(seen).toEqual([
        {
          method: "POST",
          url: "http://localhost/api/portal/ventures?x=1",
          header: "1",
          body: '{"name":"Acme"}',
        },
      ]);
    } finally {
      await close();
    }
  });

  it("answers 404 outside /api/portal and 500 when the handler throws", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const { base, close } = await start(async () => {
      throw new Error("boom");
    });
    try {
      expect((await fetch(`${base}/index.html`)).status).toBe(404);
      expect((await fetch(`${base}/api/portalx`)).status).toBe(404);
      expect((await fetch(`${base}/api/portal/health`)).status).toBe(500);
    } finally {
      await close();
    }
  });
});
