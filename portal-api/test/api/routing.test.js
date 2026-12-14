import { describe, expect, it } from "vitest";
import { routeOf } from "../../lib/http/request.js";
import { compileRoutes, matchRoute } from "../../lib/http/router.js";
import { PARAM_TESTS, ROUTES } from "../../lib/routes.js";
import { createTestApp } from "../helpers/app.js";

const url = (text) => new URL(text, "https://www.entcornell.com");

describe("routeOf", () => {
  it("prefers the __route parameter the Vercel rewrite adds", () => {
    expect(routeOf(url("/api/router?__route=people/p_abcdefghij"))).toBe("people/p_abcdefghij");
    expect(routeOf(url("/api/portal/ignored?__route=health"))).toBe("health");
  });

  it("falls back to the path after /api/portal", () => {
    expect(routeOf(url("/api/portal/admin/audit?limit=5"))).toBe("admin/audit");
    expect(routeOf(url("/api/portal"))).toBe("");
  });

  it("trims slashes at both ends", () => {
    expect(routeOf(url("/api/portal/people/"))).toBe("people");
    expect(routeOf(url("/api/portal//people//"))).toBe("people");
    expect(routeOf(url("/api/router?__route=/me/profile/"))).toBe("me/profile");
    expect(routeOf(url("/api/router?__route="))).toBe("");
  });

  it("decodes the path and gives null when it can't", () => {
    expect(routeOf(url("/api/portal/photos/abc%2Ddef"))).toBe("photos/abc-def");
    expect(routeOf(url("/api/portal/%E0%A4%A"))).toBeNull();
  });
});

describe("matchRoute", () => {
  const table = compileRoutes([
    { method: "GET", path: "things" },
    { method: "POST", path: "things" },
    { method: "GET", path: "things/:id" },
    { method: "DELETE", path: "things/:id" },
    { method: "GET", path: ":collection" },
  ]);
  const tests = { collection: (value) => value === "people" };

  it("captures parameters", () => {
    const match = matchRoute(table, "things/t1", "DELETE", tests);
    expect(match.status).toBe(200);
    expect(match.params).toEqual({ id: "t1" });
    expect(match.allow).toEqual(["GET", "DELETE", "OPTIONS"]);
  });

  it("gives 405 with the allowed methods for a known path", () => {
    expect(matchRoute(table, "things", "PUT", tests)).toEqual({
      status: 405,
      allow: ["GET", "POST", "OPTIONS"],
    });
  });

  it("gives 404 for unknown paths and parameters that fail their test", () => {
    expect(matchRoute(table, "things/t1/more", "GET", tests).status).toBe(404);
    expect(matchRoute(table, "ventures", "GET", tests).status).toBe(404);
    expect(matchRoute(table, "people", "GET", tests).status).toBe(200);
    expect(matchRoute(table, "", "GET", tests).status).toBe(404);
  });

  it("never captures an empty segment", () => {
    expect(matchRoute(table, "things/", "GET", tests).status).toBe(404);
  });

  it("only accepts collection names from schema.js as :collection", () => {
    expect(matchRoute(ROUTES, "people/p_abcdefghij", "PATCH", PARAM_TESTS).status).toBe(200);
    expect(matchRoute(ROUTES, "accounts/a_abcdefghij", "GET", PARAM_TESTS).status).toBe(404);
    expect(matchRoute(ROUTES, "admin/accounts", "GET", PARAM_TESTS).entry.path).toBe(
      "admin/accounts",
    );
  });
});

describe("the request pipeline", () => {
  it("answers an unknown route with 404 not_found", async () => {
    const app = await createTestApp();
    const result = await app.call("GET", "nothing/here");
    expect(result.status).toBe(404);
    expect(result.json).toEqual({
      error: { code: "not_found", message: "There is no such endpoint." },
    });
  });

  it("answers the root with 404", async () => {
    const app = await createTestApp();
    expect((await app.call("GET", "")).status).toBe(404);
    const viaRewrite = await app.call("GET", "", {
      url: "https://portal.test/api/router?__route=",
    });
    expect(viaRewrite.status).toBe(404);
  });

  it("answers a wrong method with 405 and Allow", async () => {
    const app = await createTestApp();
    const result = await app.call("PUT", "people");
    expect(result.status).toBe(405);
    expect(result.json.error.code).toBe("method_not_allowed");
    expect(result.headers.get("allow")).toBe("GET, POST, OPTIONS");
  });

  it("answers OPTIONS with 204, Allow and no CORS headers", async () => {
    const app = await createTestApp();
    const result = await app.call("OPTIONS", "people/p_abcdefghij", {
      headers: { "X-ENT-Portal": null, Origin: "https://evil.example" },
    });
    expect(result.status).toBe(204);
    expect(result.headers.get("allow")).toBe("GET, PATCH, DELETE, OPTIONS");
    expect(result.headers.get("access-control-allow-origin")).toBeNull();
    expect(result.bytes.length).toBe(0);
  });

  it("routes the Vercel rewrite's __route like the path", async () => {
    const app = await createTestApp();
    const { cookie } = await app.member();
    const direct = await app.call("GET", "people/", { cookie });
    const rewritten = await app.call("GET", "", {
      cookie,
      url: "https://portal.test/api/router?__route=people",
    });
    expect(direct.status).toBe(200);
    expect(rewritten.json).toEqual(direct.json);
  });

  it("does not take a route from a query parameter named path", async () => {
    const app = await createTestApp();
    const result = await app.call("GET", "", {
      url: "https://portal.test/api/portal/?path=health",
    });
    expect(result.status).toBe(404);
  });
});
