import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

// vercel.json, as Vercel reads it. Vercel compiles each `source` into a regular expression;
// the patterns below are what these sources compile to, so the expected routing is checked
// here without a deployment.
const vercel = JSON.parse(readFileSync(join(import.meta.dirname, "..", "vercel.json"), "utf8"));
const API_SOURCE = /^\/api\/portal\/(.*)$/;
const SPA_SOURCE = /^\/((?!api\/).*)$/;

describe("vercel.json", () => {
  it("sends every /api/portal/ path to the API, trailing slash included", () => {
    const [api, spa] = vercel.rewrites;
    expect(api).toEqual({
      source: "/api/portal/:path(.*)",
      destination: "https://ent-portal-api.vercel.app/api/portal/:path",
    });
    expect(spa).toEqual({ source: "/((?!api/).*)", destination: "/index.html" });
    for (const path of ["/api/portal/", "/api/portal/bootstrap/", "/api/portal/photos/abc"]) {
      expect(path).toMatch(API_SOURCE);
    }
    // API paths never get the site's HTML, so a wrong API path answers 404, not a page.
    for (const path of ["/api/portal/", "/api/portal/bootstrap/", "/api/other"]) {
      expect(path).not.toMatch(SPA_SOURCE);
    }
    for (const path of [
      "/",
      "/brothers",
      "/brothers/ada-example",
      "/portal/join",
      "/newsletter/3",
    ]) {
      expect(path).toMatch(SPA_SOURCE);
    }
  });

  it("sends a referrer policy, nosniff and no framing by other sites on every response", () => {
    const [{ source, headers }] = vercel.headers;
    expect(source).toBe("/(.*)");
    expect(Object.fromEntries(headers.map(({ key, value }) => [key, value]))).toEqual({
      "Referrer-Policy": "strict-origin",
      "X-Content-Type-Options": "nosniff",
      "X-Frame-Options": "SAMEORIGIN",
      "Content-Security-Policy": "frame-ancestors 'self'",
    });
  });
});
