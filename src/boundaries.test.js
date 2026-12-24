import { readFileSync, readdirSync } from "node:fs";
import { dirname, join, relative, resolve, sep } from "node:path";
import { describe, expect, it } from "vitest";

// The portal is moving to its own repo, so the site and the portal don't import from each other.
// What both use is in src/shared/, which imports from neither.
const ROOT = join(import.meta.dirname, "..");
const IMPORT = /(?:from\s+|import\s*\(?\s*)["'](\.[^"']+)["']/g;

function areaOf(path) {
  if (path.startsWith("portal-api/")) return "api";
  if (path.startsWith("src/components/portal/")) return "portal";
  if (path.startsWith("src/shared/")) return "shared";
  return "site";
}

const ALLOWED = {
  site: ["site", "shared"],
  shared: ["shared"],
  portal: ["portal", "shared", "api"],
};
// App.jsx loads the portal's pages, and the contract is the one bridge to the API's schema.
const EXCEPTIONS = { "src/App.jsx": "portal", "src/shared/contract.js": "api" };

function imports() {
  return readdirSync(join(ROOT, "src"), { withFileTypes: true, recursive: true })
    .filter((entry) => entry.isFile() && /\.jsx?$/.test(entry.name))
    .filter((entry) => !entry.name.includes(".test.") && !entry.parentPath.endsWith("test"))
    .flatMap((entry) => {
      const file = join(entry.parentPath, entry.name);
      const from = relative(ROOT, file).split(sep).join("/");
      return [...readFileSync(file, "utf8").matchAll(IMPORT)].map(([, path]) => ({
        from,
        to: relative(ROOT, resolve(dirname(file), path))
          .split(sep)
          .join("/"),
      }));
    });
}

describe("the site and the portal", () => {
  it("only share code through src/shared", () => {
    const found = imports();
    expect(found.length).toBeGreaterThan(100);
    const crossing = found.filter(
      ({ from, to }) =>
        !ALLOWED[areaOf(from)].includes(areaOf(to)) && EXCEPTIONS[from] !== areaOf(to),
    );
    expect(crossing).toEqual([]);
  });
});
