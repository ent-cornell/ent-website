import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

// vercel.json, as Vercel reads it. Vercel compiles each `source` into a regular expression;
// the patterns below are what these sources compile to, so the expected routing is checked
// here without a deployment.
const vercel = JSON.parse(readFileSync(join(import.meta.dirname, "..", "vercel.json"), "utf8"));
const FEED_SOURCE = /^\/api\/portal\/public\/(.*)$/;
const SPA_SOURCE = /^\/((?!api\/|_vercel\/).*)$/;

describe("vercel.json", () => {
  it("gets the portal's public feeds, and nothing else of its API, from the portal", () => {
    // The second gives each page its own HTML (pageMeta.test.js).
    const [feeds, , spa] = vercel.rewrites;
    expect(feeds).toEqual({
      source: "/api/portal/public/:path(.*)",
      destination: "https://portal.entcornell.com/api/portal/public/:path",
    });
    expect(spa).toEqual({ source: "/((?!api/|_vercel/).*)", destination: "/index.html" });
    for (const path of ["/api/portal/public/people", "/api/portal/public/ventures/v_a/logo"]) {
      expect(path).toMatch(FEED_SOURCE);
    }
    // The rest of the API answers 404 here, never the site's HTML.
    for (const path of ["/api/portal/people", "/api/portal/auth/login", "/api/other"]) {
      expect(path).not.toMatch(FEED_SOURCE);
      expect(path).not.toMatch(SPA_SOURCE);
    }
    // Vercel's own files, the visit counter's script included.
    expect("/_vercel/insights/script.js").not.toMatch(SPA_SOURCE);
    for (const path of ["/", "/brothers", "/brothers/ada-example", "/newsletter/3"]) {
      expect(path).toMatch(SPA_SOURCE);
    }
  });

  it("redirects the portal's old address to its own, page included", () => {
    expect(vercel.redirects).toEqual([
      { source: "/portal", destination: "https://portal.entcornell.com", permanent: false },
      {
        source: "/portal/:path*",
        destination: "https://portal.entcornell.com/:path*",
        permanent: false,
      },
    ]);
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
