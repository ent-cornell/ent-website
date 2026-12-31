// The build step that gives each page its own HTML, with its title, description and link preview
// (src/pageMeta.js): dist/pages/<page>/index.html, served by the rewrite in vercel.json.
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { PAGE_META, tabTitle } from "../src/pageMeta.js";

const SITE = "https://www.entcornell.com";

const escape = (text) =>
  text.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

// Fails the build when index.html no longer has the tag, rather than publish the home page's.
function replaceOnce(html, pattern, text) {
  if (html.match(new RegExp(pattern, "g"))?.length !== 1) {
    throw new Error(`index.html should have exactly one ${pattern}`);
  }
  return html.replace(pattern, (_, before, after) => before + escape(text) + after);
}

const meta = (name) => new RegExp(`(<meta\\s+(?:name|property)="${name}"\\s+content=")[^"]*(")`);

/** index.html as the page at `path` should have it. */
export function pageHtml(html, path) {
  const { title, description } = PAGE_META[path];
  const changes = [
    [/(<title>)[^<]*(<\/title>)/, tabTitle(title)],
    [meta("description"), description],
    [meta("og:title"), tabTitle(title)],
    [meta("og:description"), description],
    [meta("og:url"), SITE + path],
    [meta("twitter:title"), tabTitle(title)],
    [meta("twitter:description"), description],
  ];
  return changes.reduce((page, [pattern, text]) => replaceOnce(page, pattern, text), html);
}

/** The list of pages for search engines, named in public/robots.txt. */
export function sitemap() {
  const urls = ["/", ...Object.keys(PAGE_META)].map(
    (path) => `  <url><loc>${SITE}${path}</loc></url>`,
  );
  return `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${urls.join("\n")}
</urlset>
`;
}

/** The Vite plugin that writes them, and the sitemap, once the build is done. */
export function pagesPlugin() {
  let outDir;
  return {
    name: "page-html",
    apply: "build",
    configResolved(config) {
      outDir = join(config.root, config.build.outDir);
    },
    async closeBundle() {
      const html = await readFile(join(outDir, "index.html"), "utf8");
      await writeFile(join(outDir, "sitemap.xml"), sitemap());
      await Promise.all(
        Object.keys(PAGE_META).map(async (path) => {
          const dir = join(outDir, "pages", path);
          await mkdir(dir, { recursive: true });
          await writeFile(join(dir, "index.html"), pageHtml(html, path));
        }),
      );
    },
  };
}
