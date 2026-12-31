import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { pageHtml, sitemap } from "../scripts/page-html.mjs";
import { PAGE_META } from "./pageMeta";

const ROOT = join(import.meta.dirname, "..");
const home = readFileSync(join(ROOT, "index.html"), "utf8");
const vercel = JSON.parse(readFileSync(join(ROOT, "vercel.json"), "utf8"));

const read = (html) => {
  const page = new DOMParser().parseFromString(html, "text/html");
  const content = (name) =>
    page.querySelector(`meta[name="${name}"], meta[property="${name}"]`).getAttribute("content");
  return { title: page.title, content };
};

describe("each page's HTML", () => {
  it.each(Object.entries(PAGE_META))("%s has its own title and preview", (path, meta) => {
    const { title, content } = read(pageHtml(home, path));
    expect(title).toBe(`${meta.title} | ENT at Cornell`);
    for (const name of ["og:title", "twitter:title"]) expect(content(name)).toBe(title);
    for (const name of ["description", "og:description", "twitter:description"]) {
      expect(content(name)).toBe(meta.description);
    }
    expect(content("og:url")).toBe(`https://www.entcornell.com${path}`);
    // Google cuts a longer one.
    expect(meta.description.length).toBeLessThanOrEqual(165);
  });

  it("is served at the page's address", () => {
    const { source, destination } = vercel.rewrites[1];
    const pages = Object.keys(PAGE_META).map((path) => path.slice(1));
    expect(source).toBe(`/:page(${pages.join("|")})`);
    expect(destination).toBe("/pages/:page/index.html");
  });

  it("is in the sitemap that robots.txt names", () => {
    const xml = new DOMParser().parseFromString(sitemap(), "application/xml");
    const pages = [...xml.querySelectorAll("loc")].map((loc) => loc.textContent);
    expect(pages).toEqual(
      ["/", ...Object.keys(PAGE_META)].map((path) => `https://www.entcornell.com${path}`),
    );
    const robots = readFileSync(join(ROOT, "public/robots.txt"), "utf8");
    expect(robots).toContain("Sitemap: https://www.entcornell.com/sitemap.xml");
  });

  it("fails the build when index.html loses a tag", () => {
    expect(() => pageHtml(home.replace(/<title>.*<\/title>/, ""), "/about")).toThrow(/title/);
  });
});
