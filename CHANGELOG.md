# Changelog

All notable changes to this project are documented here.
The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/).
The site is deployed continuously from `main`, so entries are grouped by date, not version.

## [Unreleased]

### Added

- The brothers portal backend in `portal-api/`: an API on Vercel Functions over Postgres (a
  Docker container locally, hosted in production). Members sign in with Google, verified
  against the roster or an invite link, and edit their own profiles; the shared brother
  password reads the portal without members-only fields; admins approve accounts, send invites,
  import and export data and rotate passwords. Includes matchmaking, the lineage tree, photo
  uploads, an audit log and rate-limited logins.
- Hardening of the portal backend before launch. The roster lets in only emails Google hosts (Gmail
  or a Workspace domain such as cornell.edu), only admins set the email or NetID of a profile that
  isn't theirs, and an email or NetID filled in by enrichment never signs anyone in. Password
  sessions end when their password changes, in the environment too. A browser that signed in with
  the current password skips the overall login limit for it, so a flood of guesses can't lock
  brothers out. Google sign-ins, every password login, approval notes and photo uploads (20 and 10
  MB a day per member) are rate limited, an IPv6 /64 counting as one address. Admin invites are for
  one named person, once, within 2 days, and are revoked when their maker stops being an admin.
  Imports keep who created a record and when, and leave records deleted since the export alone. Old
  sign-in audit entries, rate-limit rows and unused uploads are cleaned up, and migrations refuse a
  pooled connection. The lineage map leaves hidden people out for everyone but admins, so their
  littles start trees of their own. A successful login gives its attempt back only to the window it
  was counted in. Everyone but admins now reads the portal as if hidden and deleted people did not
  exist (a member still sees their own profile): no link, author name, family name or photo leads to
  them, a member's link to one is refused like an unknown id, even when an admin hides them during
  the write, and an edit keeps the links its writer can't see. Records keep the Google account of
  who wrote them, so a member who wrote before having a profile, after it was deleted or through an
  import stays unnamed once hidden, and migration 0004 fills in the authors of older rows from the
  audit log. A competition's placements keep their hidden team members on the same team when places
  tie, and when a member changes the place or prize of a row whose whole team they can't see, and
  admins can save a list a member's edit took past its limit. A member can link an uploaded photo
  only when they may load it (their own upload, or one a record they see shows), so a hidden or
  deleted member's old photo id is refused like an unknown one, and a photo that is also a hidden or
  deleted member's is withheld from `GET /photos/:id` and the public logo route whatever else links
  it. A big that would close a loop through someone hidden gets a neutral refusal, a member changes
  their own email or NetID at most 5 times in a 24-hour window, and both refusals are audited.
  Migrations 0003 and 0004 must run before the code that needs them is deployed.
- Deployment checks for the portal API: `GET /api/portal/health` answers `503` unless the
  configuration is complete and Postgres answers with the newest migration applied, and the
  deployment serves no static file but `robots.txt`, so the function's source is never served.
- A public ventures feed in the portal API for the Student Ventures page:
  `GET /api/portal/public/ventures` lists the ventures members mark "Show on entcornell.com", with
  only their public fields and the names of founders the brother password can see, and
  `GET /api/portal/public/ventures/:id/logo` serves their uploaded logos. Both need no session and
  are cached by the CDN for five minutes. Ventures now have up to three sectors from a fixed list
  instead of one category, a status (active, acquired or closed) and the "Show on entcornell.com"
  switch, which a venture's founders and admins can turn on. Migration 0005 maps each old category
  to its closest sector, older export files import the same way, and matchmaking compares sectors.
  Migration 0006 gives a venture whose stage is acquired or closed that status, and older export
  files import the same way. `lib/schema.js` exports `VENTURE_SECTORS`, `VENTURE_STATUSES` and
  `PROGRAM_SUGGESTIONS` for the site's forms. Migrations 0003 to 0006 must run before the code that
  needs them is deployed.
- Founders own their ventures in the portal API. Admins aside, a venture with founders a member
  can see changes only by one of those founders (`403` "Only this venture's founders or an admin
  can change it."), and one with none they can see by any member, who may claim it by adding
  founders. A write may leave a venture shown on entcornell.com only when the writer's own
  profile is among its founders (`403` with `{ "showOnSite": "founders only" }`), so an account
  with no profile can't show one; anyone who may change a venture can take it off. Hidden and
  deleted founders count as absent, so no answer gives them away. Every venture the API sends
  carries `canEdit`, the same rule for the viewer, for the site's Edit button. A member's change
  is judged on the venture as read and goes through only if it is still at that version, so a
  claim in between answers `409 version_conflict`, also when the member's `If-Match` names a
  later version (a guessed next version no longer slips a change past a claim).
- Unique venture names. Two live ventures can't share a name key (`ventureNameKey` in
  `lib/schema.js`: the name decomposed with compatibility folding (NFKD), with everything but the
  letters a to z and digits removed, in lowercase), and a name needs a letter or a digit. So
  full-width, mathematical, circled and ligature letters and Roman numerals count as the letters
  they stand for; look-alike letters of other scripts are a documented gap. Migration 0007 adds
  the key as a generated column with a unique index on live ventures, so of two saves at the same
  moment one wins, and migration 0008 rebuilds it with NFKD. 0008 stops, leaving the database at
  0007, if a live venture's name has no key or two live names share the new one; the README has
  the query to run before the deploy. A clash on create, rename, restore or import answers
  `409 conflict` with `{ "name": "already listed" }` (in an import, `400` naming the record).
  Migrations 0007 and 0008 must run before the code that needs them is deployed.
- Durability for the portal API. A daily Vercel Cron calls `GET /api/portal/cron/backup`, which
  needs `Authorization: Bearer <CRON_SECRET>` (refused while the new `CRON_SECRET` is unset) and
  writes the same JSON as the admin export to the private Blob store under `backups/`, keeping the
  newest 35; a missing secret is logged once per cold start. A git deploy of the API skips when
  nothing under `portal-api/` changed since the last deployed commit; a branch's first deploy and a
  redeploy of the same commit always build, so new environment variables take effect. A daily GitHub
  workflow checks `/api/portal/health` and opens, updates and closes a `portal-down` issue; its
  scheduled runs wait until the repository variable `PORTAL_LIVE` is `true`, set at launch, and its
  token can only write issues. Dependabot opens one pull request a month with the API's minor and
  patch updates. The API's README has a "Keeping it running" section: who owns each piece, how to
  deploy, how to move hosting, the database and the Google client to the club, what to do when the
  health check fails, and a yearly checklist.
- The site's dev server proxies `/api/portal` to the portal API on port 3001.
- A `portal-api` CI job that runs its tests against a Postgres 18 service container, the same
  major version as the hosted production database.
- A decision record for the portal backend in `docs/decisions/`.

### Removed

- The old home page (`Home.jsx`, `EndeavorsPopup.jsx`, `EndeavorsData.js`), replaced by the
  new one.
- Colin O'Brien and Cali Bernier from the Brothers page, with their headshots.

### Changed

- The recruitment section shows Ezra Cornell drawn in characters instead of the 3D rocket.
  three.js, gsap and the 3D models are gone, about 1 MB of JavaScript less.
- "A year at ENT" no longer pins the page: the strip slides by itself in a loop and
  can be swiped or dragged.
- The Alumni section is hidden from the Brothers page; its data stays in `BrothersData.js`.
- The shared navbar is dark red on every non-home page, with a white logo and white
  navigation links. The Home navbar is transparent with a deep maroon logo and links, and
  becomes solid dark red when the venture mosaic takes over or the phone menu opens.
- Vertically aligned the About page's Ideation, Validation and Execution steps at every
  screen size.
- Added the About3 member photo beside the New Member Education content.
- Student Venture hover cards now use the brightest or darkest sampled image color,
  with white text and a white Learn more button whose text matches the hover color.
- Replaced the shared ENT logo and browser emblem with the new `logo_new.svg` and
  `emblem.svg` brand assets.
- Standardized card surfaces at 6px corners and primary buttons at fully rounded
  pill corners across the site. Button hover states lighten the red without movement.
- Capped large section-heading sizes on the About and Founders home pages for
  consistent typography on wide screens.
- Made the Home hero's “missing.” use the same heading font as the surrounding text,
  with italic styling and a new red-brown color.
- Tightened the Home hero heading letter spacing, including the black text and italic
  “missing.” accent.
- Reduced the shared header wordmark slightly so the navbar feels tighter.
- Restored horizontal padding and centering margins on the Founders home recruitment
  section while leaving it free of vertical padding.
- Simplified the shared Footer to the logo, Cornell registration and Equal Education
  text on the left, with the navigation links and social icons on the right;
  removed the Apply Here Now callout.
- Updated the Student Ventures grid to match the Founders home venture-wall style,
  with responsive four-, three- and two-column layouts, 3:2 rounded tiles and average-image-color hover overlays with blurbs and
  founder names and Learn more links. Venture photos and logos fill each tile completely, with a
  fade-only hover effect. The card control is labeled “Learn more.”
- The header links are now Home, About, Ventures, Recruitment and Brothers. The Footer
  also links Values, SBC and Newsletter.
- On touch screens, Student Venture cards show the venture's name and a tap opens its
  details.
- The home page names the upcoming recruitment season (`NEXT_RECRUITMENT_SEASON`).
- Link previews use the new emblem as a PNG.
- The entire site now uses one shared NavBar and Footer layout, including the Founders
  home.
- Removed the Fall-to-Spring progress bar, season/location tags, numbered captions and
  caption lines from the Founders home year section.
- Rounded the Founders home venture wall tiles to match the mosaic photo frames.
- Main section headings across the About, Brothers and Founders home pages now use black
  text, with Montserrat and Kaisei Opti for the shared typography.
- **README redesigned** in ENT's colors: banner, live screenshots (desktop and phone),
  diagrams of how the site works, how content flows to pages, the image pipeline and the
  path from a change to production, step-by-step guides, brand reference and
  troubleshooting.

### Added

- **New home at `/`**, in a rose-copper metal identity with Playfair Display and DM Mono:
  - a pinned, scroll-driven hero: Paul Graham's "Live in the future, then build what's
    missing." turns into "ENT turns Cornell students into founders." and "With real
    companies.", then spotlights Stride, BUZZ, N1X and Hotake with their founders, and
    ends on a wall of every ENT venture's logo;
  - "A year at ENT": a pinned film strip of real chapter moments, fall to spring;
  - "Builders, and friends.": four drifting rows of chapter photos;
  - recruitment with ENT's 3D rocket (three.js, loaded only near the section, desktop only)
    and a footer.
    Photos come from the ENT media library, converted to WebP. Every other page keeps its
    original design; the old preview link `/new` redirects to `/`.
    Its nav and footer link to every existing page (About, Values, Ventures, SBC, Brothers,
    Recruitment, Newsletter).
- `scripts/optimize-model.mjs` shrinks 3D models for the web (the rocket went from 58 MB to
  0.9 MB).
- Taglines for every venture in `StudentVenturesData.js`; Kate Stiens added as Stride's
  co-founder.
- `npm run readme:assets` regenerates the README banner and screenshots with headless
  Chrome.
- `src/readme.test.js` fails CI when the README misses a route, content file, npm script or
  screenshot.

## 2026-11-10 (images)

### Changed

- **Images are 94% smaller.** All 231 photos were resized to the size the page shows and
  converted to WebP: `public/` went from 358 MB to 21 MB, so pages load far faster on
  phones. Logos and icons are unchanged.
- **Image paths are absolute** (`/images/...`), so they keep working on nested pages such
  as `/newsletter/3`.

### Added

- `npm run images` (`scripts/optimize-images.mjs`) to optimize new photos and update their
  references.
- Tests that fail on relative image paths and on any image over 1 MB.

### Removed

- Dependabot. The site has two pinned CI actions; they are bumped by hand.

## 2026-11-10 (Vite migration)

### Changed

- **Build tool: Create React App → Vite.** Faster dev server and builds, and off an
  unmaintained toolchain. Vercel now builds with `vercel.json` (output `dist/`).
- **Accessibility.** Recruitment timeline items, application rounds, venture cards and the
  About menu work with the keyboard; the venture and newsletter modals use native dialogs.
- **Recruitment dates are parsed the same way in every browser**, and invalid dates (like
  "TBD") no longer count as January 1.
- **Member data moved to `src/components/BrothersData.js`.**

### Added

- CI on every pull request: lint (oxlint), format (Prettier), tests (Vitest), dead-code
  check (knip) and the production build.
- Tests for the recruitment timeline, every route, and every image path referenced by the
  site.
- Repo docs: CONTRIBUTING, SECURITY, CLAUDE.md, PR and issue templates, commit guard.

## 2026-11-10

### Removed

- Dead code and 49 unused images (~55 MB). README rewritten.
- Removed the red hover state from Home venture spotlight names.
