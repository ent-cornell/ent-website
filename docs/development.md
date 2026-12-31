# Checks, hosting and brand

## Quality checks

Every pull request runs `.github/workflows/ci.yml`. Each check reports even if another one
fails, so one run shows every problem.

| Check     | Tool                                           | Catches                                                              |
| --------- | ---------------------------------------------- | -------------------------------------------------------------------- |
| Lint      | [oxlint](https://oxc.rs)                       | Bugs, React hook mistakes, accessibility problems; warnings fail too |
| Format    | [Prettier](https://prettier.io)                | Inconsistent formatting (`npm run format` fixes it)                  |
| Tests     | [Vitest](https://vitest.dev) + Testing Library | Broken pages and content mistakes (below)                            |
| Dead code | [knip](https://knip.dev)                       | Unused files, exports and dependencies                               |
| Build     | [Vite](https://vite.dev)                       | Anything that would break the production build                       |

What the tests protect:

- **Every route renders** its page, and `/members` still redirects to `/brothers`.
- **The recruitment timeline** opens and closes with the mouse and the keyboard.
- **The event popup** picks the right next event, and every timeline date is readable.
- **Every image path** in the code points to a file that exists and uses a leading `/`, and
  no image in `public/` is over 1 MB.
- **The README** lists every route, content file, npm script and screenshot
  ([below](../CONTRIBUTING.md#standards)).

For a change that only touches content (the data files in the table under
[Update the content](../README.md#update-the-content), `public/`, `docs/` or Markdown),
`npm run check:content` is enough before you push. It runs the same steps as the full check,
but checks the formatting of the files you changed only and runs only their tests: the ones
that import a changed content file, plus the image and README checks. A change
that touches anything else, or deletes a content file, stops with the list of files that need
the full check, and CI still runs everything on the pull request.

Locally, `git commit` runs the commit guard (`.githooks/`, `scripts/git-guard.mjs`), which
blocks `.env` files, build output and AI attribution trailers.

## Hosting

A tab that was open before the deploy keeps the old build. When it opens a page that loads on
demand (a brother's page, the ventures), that page's file from the old build is gone, so
`src/reloadAfterDeploy.js` reloads the tab once to get the new build.

`vercel.json` tells Vercel to build with `npm run build` into `dist/` and to send every route
but `/api/…` to `index.html`, so links like `/brothers` work when opened directly (files in
`public/` are served first). The pages in `src/pageMeta.js` get their own copy of it, which the
build writes with their title, description and link preview (`scripts/page-html.mjs`). Before that, `/portal` and its pages
redirect to portal.entcornell.com, and `/api/portal/public/*`, the portal's two public feeds, is
forwarded there; any other `/api/` path answers 404 instead of the site's page. Every response also gets `Referrer-Policy: strict-origin`,
`X-Content-Type-Options: nosniff` and `X-Frame-Options: SAMEORIGIN` with
`Content-Security-Policy: frame-ancestors 'self'`, so other sites can't frame the site.
`src/hosting.test.js` checks this file. A full Content-Security-Policy is not set yet: it
needs Google sign-in and the fonts tested on a preview deployment first. The full workflow and commit format are in
[CONTRIBUTING.md](../CONTRIBUTING.md).

## Visitor statistics

Vercel Web Analytics counts page views, without cookies (`src/components/VisitCounter.jsx`). They
are in the project's Analytics tab on Vercel. The free plan keeps a month of history, so write down
the numbers at the end of each recruitment season.

How a season is going: people who visit the site, then `/recruitment`, then `/apply`, which opens
the form, and then the answers in the form. Share `www.entcornell.com/apply` in posts and QR codes
so that they count too. Referrers shows where people come from.

What it records is on the privacy page. A change to one is a change to the other. A tool that uses
cookies or identifies people would need a consent notice first.

## Brand

The look since December 2026, for any new page. The values are in `:root` in `src/index.css`.

| Color | Hex       | Used for                        |
| ----- | --------- | ------------------------------- |
| White | `#FFFFFF` | Every page's background         |
| Ink   | `#17191C` | Titles, text and buttons        |
| Soft  | `#5D636B` | Secondary text                  |
| Sky   | `#DCEAF5` | The footer and the contact page |
| Red   | `#B31B1B` | The logo only                   |

**Type:** [Host Grotesk](https://fonts.google.com/specimen/Host+Grotesk) for everything.
**Motion:** a page title's words rise in turn (`src/components/Words.jsx`) and photos settle in
as they are scrolled to (`.ent-rise`). Nothing moves for visitors who ask for reduced motion.
`src/shared/` keeps the portal's maroon and serif; `Brothers.css` and `StudentVentures.css` dress
it for the site.
**Logo:** `public/logo_new.svg`, with `public/emblem.svg` for the shield emblem.
