# Changelog

All notable changes to this project are documented here.
The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/).
The site is deployed continuously from `main`, so entries are grouped by date, not version.

## [Unreleased]

### Added

- Visitor statistics without cookies (Vercel Web Analytics), and what they record on the privacy page.
- `/apply`, a short address that opens the application form, so the statistics show how many people go
  on to apply.
- A new look on every page: white, one typeface (Host
  Grotesk), red only in the logo, and the chapter inside the ENT shield, which
  grows to fill the screen with a video on scroll. The home page shows a piece of each part of ENT and links to its page.
  The old look was dated. The comparison with sixteen other sites behind it is in
  `docs/decisions/2026-12-26-redesign.md`.
- `/studentVentures` shows each venture's line and founders under its logo, without a hover.
- On phones, the home page's shield holds the whole chapter and the video frames each scene on its
  people. The video replaces the photos in one quick fade instead of showing through them.
- On phones, the About title fits the narrowest screens, the LinkedIn buttons cover less of the photo and
  text links are easier to tap.
- A shorter README. Its detail moved to `docs/content.md`, `docs/pages.md` and `docs/development.md`.
- Each page has its own title and description, in the tab, in Google and in the preview of a shared link
  (`src/pageMeta.js`). They all had the home page's. A shared link shows the chapter
  in the shield (`public/share.jpg`) instead of the emblem. Google gets a `sitemap.xml`.
- `/brothers` lists the newest pledge class first and has links to each one.
- A tab icon that reads on dark tabs and in Google: the emblem in red on white, with thicker lines (`public/favicon.svg`),
  with a clearer page title, description and site name for search results.
- Dhruvpratap Singh is in the Nu class.
- Thirty-two brothers have their portrait from the Fall 2026 photo session, all framed alike.
  The other portraits are cropped again from their full-size originals to match them, and JP Coogan has a photo.
- The Spring 2027 executive board, with a LinkedIn button on each card. `/brothers` takes the board and who is hidden from
  `BrothersData.js`, not from the portal, until the portal's redesign. Pradhi, who graduated, is off
  the page.
- About tells where ENT comes from and shows a year of the chapter.
- A brother's page lists the major and the minor on lines of their own.
- `/recruitment` in the new look. It says that applications aren't open yet until
  `RECRUITMENT_OPEN` is turned on in `recruitmentEvents.js`, so a past season's dates and form no
  longer show. The Brothers page's button leads there instead of to the fall form.
- On Rotation, Kate Sahin's current venture, in place of Hotake on the home page and in the
  Ventures page's fallback list, at her request.
- The Values and Newsletter pages are gone; their addresses redirect to About and the home page.
- A "Member portal" link in the footer. It used to be reachable only through the hidden portrait.
- `/contact`, for clubs, companies, speakers and alumni. The portrait that opens the member
  portal moved there from the home page.

- Roles and approval rules in `CONTRIBUTING.md`: the chapter owns the repo and the VP of Tech
  maintains it and approves every change, whoever makes it. `.github/CODEOWNERS` asks them for
  the review. `CLAUDE.md` now points to these rules instead of a file on one person's machine.
- The repo moved from the `entcornell` user account to the `ent-cornell` GitHub organization, so
  people can hold roles without sharing a login. GitHub redirects the old links.
- `npm run check:content`, the quick check for a content-only change (the data files in the
  README's Update the content table, `public/`, `docs/`, Markdown). It runs the same steps as
  the full check (lint, formatting, tests, dead code, build), but checks the formatting of the
  changed files only and runs only their tests: the ones that import a changed content file,
  plus the image and README checks. It skips the portal's tests unless the portal's own content
  changed, and it stops and lists the files that need the full check when a change touches
  anything else or deletes a content file. CI still runs everything on the pull request.
  `.github/copilot-instructions.md` tells Copilot to use it and to leave the merge to a person.
  Removing newsletter content had taken minutes in a Codespace, because the full check runs
  every test, most of them the portal's.
- A member who opens their own card in the portal (from the directory or anywhere else) gets an
  "Edit your profile" button that takes them to Account. Members asked how to edit after signing
  in: on a phone the portal's menu scrolls sideways, and Account, its last tab, starts out of
  view.
- Every brother on `/brothers` has their own page, `/brothers/<name>` (such as
  `/brothers/abe-zinn-lippard`), opened by a click on their card: their photo, e-board role and
  note, pledge class and graduation year, majors and minors, involvements, hobbies, and their
  email with a Contact button when they show it. Back, or the page's "All brothers" link,
  returns to the same spot on `/brothers`, and a new visit to `/brothers` opens at the top.
  A member who takes their card off the site loses the page too. The Account page's preview
  shows the card and the page it opens.

- Member statuses update on their own after each semester. When a pledge class's semester ends
  (Fall on January 1, Spring on June 1, Summer on September 1, in America/New_York), its new
  members become active brothers, and on June 1 of their graduation year current members become
  alumni, which takes them off the Brothers page and takes their card's approval away. The
  portal API runs the rules before the first request of each day, once a day across instances,
  and stores the last day it ran in `settings` (`semester_last_run`), so each date applies once
  and an admin's later change stays. The first run only records the day. A failed run is logged
  and never fails the request; that instance tries again five minutes later. An instance that
  finds another one mid-run skips it without waiting, and a run gives up after 2 seconds on a
  lock. Each run that moves someone writes one "Semester update" audit entry. The Admin page has
  a new Pledge classes section to add a class with its semester and set the semester of existing
  ones. A new class gets the next semester it can still finish by default, and the form warns
  when the semester typed has already ended. The section lists class names people carry with no
  class yet and current members with no graduation year, and flags a class whose semester has
  ended while it still has new members. Only admins set a class's semester. No migration.
- Brothers add their own card to the public Brothers page from the portal, as founders put
  ventures on Student Ventures. The Account page has "Show my profile on entcornell.com", which
  says exactly what shows publicly (name, photo, pledge class, graduation year, majors and
  minors, campus involvement and hobbies, an e-board role, and the email only if they choose),
  with a preview of the card, a choice to show the email and a Contact button, a slider for the
  photo's crop and the card's status (on the site, waiting for approval, or off). An admin
  approves a card before it shows, and again after a member's new name or photo, or when they
  turn the email on; turning it off takes it off within a few minutes. The Admin page's
  entcornell.com section lists the brothers waiting and those changed since approval next to the
  ventures, with Approve, "Looks fine" and "Take off", and the person dialog lets admins set the
  e-board role and its order. `/brothers` shows the new public feed (`GET /public/people`, with
  `GET /public/people/:id/photo` for uploaded photos): the e-board first, in order, then each
  pledge class oldest first, with no cards while it loads. `BrothersData.js` stays the fallback
  when the feed fails or lists nobody. Migration 0011 adds `show_on_site`, `show_email_on_site`,
  `photo_focus`, `site_role`, `site_role_order` and the `site_approved_*` columns to `people`,
  with everyone off the site, and `npm run db:brothers-page -- [--dry-run]` brings the static
  page's people into the portal once (matched by email, NetID, then name). It leaves anyone it
  brought in before or who already chose alone, skips alumni, shows an email only when the
  portal's is the page's, and approves only cards whose text matches one of the person's entries on the page and whose
  photo is one the page shows for them (spacing and a page "N/A" aside; an e-board member has two
  entries, which can differ); the rest wait in Admin,
  which now shows each card's majors, minors, involvement and hobbies. A member's move from
  alumni back to a listed status, and a delete, take the approval away, and the card's status
  says when an approved card is held back because the person is hidden or alumni. The
  privacy page says which fields a card shows.
- Members keep their portal account when they leave Cornell. The Account page has a "Sign-in"
  section that names the Google account they sign in with and moves the portal account to
  another one ("Use another Google account"), such as a personal Gmail, before they lose the
  school one. `POST /me/google` verifies the new ID token exactly as sign-in does and moves the
  account's Google subject and email in one transaction, audited as `account.google` without the
  token; only an active member's own Google session may do it (5 tries an hour), never the
  brother or admin password, and a Google account that already has a portal account, or the one
  they already use, is refused. The old Google account no longer signs in to it, and the
  session stays. A "Contact email" section shows the email on their profile, says it is where the
  chapter reaches them and that a school address should change before they lose it, and saves a
  new one with the profile's version. For a member who already lost access, an admin moves the
  profile to the new Google account they signed in with: "Move a profile here" on the Admin
  page's Accounts, or `POST /admin/accounts/:id/move`, asks first, then links the new account and
  unlinks and disables the old one in one transaction, audited as `account.move`. The portal
  API README has a new "When a member loses their Google account" section.
- A show and hide button on every password field in the portal: the sign-in and the Admin
  page's two new password fields. An eye button named "Show password", with
  `aria-pressed` for its state, switches the field between hidden and shown text, keeps focus
  and the cursor where they were, and hides it again after a sign-in or a save.

- Invite codes, so members get in without waiting for an admin. Every member invite now also
  has an 8-character code from Crockford's base32 (no I, L, O or U), shown once as `XXXX-XXXX`
  next to the link; admin invites have none. A Google account waiting as pending types it on the
  "Almost in" screen, which now leads with "Have a code from the chapter? Type it to get in now",
  and `POST /auth/code` lets it in at once, exactly as the invite's link would (a use taken, the
  invite's person linked when free, a new profile in its pledge class); several tries sent at
  once from one account take one use. Codes match without regard to case, hyphens or spaces,
  and full-width characters and the invisible characters copy-paste can add are read too. Only an HMAC of the code, keyed with the session secret, is
  stored (migration 0010 adds `invites.code_hash`; invites made before it keep working as links).
  Every code that doesn't work gets the same answer, "That code doesn't work. Check it with
  whoever sent it.", tries are limited to 5 per 15 minutes per account and 20 failures an hour
  per address (tries the account limit turns away don't count there, so one account can't block
  its network), and the audit log records each try (`auth.code`) without the code. The Admin page
  shows the code with a copy button and a line on sharing it, and "Make a chapter code" makes a
  member invite for the whole chapter (no person, 500 uses, 60 days). Approvals stay for anyone
  without a code or link.

- Third follow-up to the approval for entcornell.com. A site path in a person's photo or a
  venture's logo must name a file in the site's image folders (`/images/`,
  `/studentbusinesses/`, `/ventures/` and the `/headshots` folders), with no `.` or `..`
  segment and no `//`, so a member can no longer link another member's photo through an API
  route like `/api/portal/photos/<id>`; the public feed, the portal and the Student Ventures page
  never show an older stored path that breaks the rule. Everyone but admins links an upload only
  when no live record links it yet, their own included, so a former founder who uploaded a
  venture's logo can't make it their photo and take it off the public page; a value sent back
  unchanged still stays. The venture form's approval warning compares the values a save stores,
  so a character the form or the API trims or strips no longer warns. Venture names and other
  founders also refuse characters that show as blank (the Hangul fillers, the blank Braille
  pattern) and those that only change the character before them (the combining grapheme joiner
  and the variation selectors).

- Second follow-up to the approval for entcornell.com. Everyone but admins may link only a
  photo they uploaded themselves, in a person's photo as in a venture's logo, so a member can no
  longer set their profile photo to another venture's uploaded logo and take that logo off the
  public page. A photo sent back unchanged still stays. Other founders' names with zero-width
  or line separator characters are refused, as venture names are. `approvalNameKey` now treats
  only ASCII spaces and tabs as spacing, so a change to a no-break, ideographic or other
  Unicode space, or to an invisible character, in the name or the other founders takes the
  approval away; a change of letter case or ASCII spacing still keeps it.

- Follow-up to the approval for entcornell.com. A member's change to an approved venture's
  logo, or to its other founders beyond case and spacing, now sends it back to an admin too,
  and the form warns before saving. A member can only use a logo they uploaded, and the public
  logo route never serves a member's profile photo, so a members-only headshot can't reach the
  public page. A venture name with zero-width or line separator characters is refused. An
  import or restore keeps an approval current when the file shows no change after it, so the
  Admin page no longer lists every restored venture as changed since approval. The venture form
  moves onto the saved venture when it changes under it (after a `409` or a refusal), keeps the
  writer's own edits, names what someone else changed and drops an admin's unsaved approval
  tick; Save is disabled once a refusal shows the venture is no longer the writer's. On the
  Admin page, rows show the venture's logo and "Take off" also unticks "Show on entcornell.com".
  Enter in the founder search adds the first match instead of saving the form.

- An admin approves a venture before it shows on entcornell.com. The public feed lists only
  live ventures with "Show on entcornell.com" ticked and an approval, so a member can no longer
  put a venture on the club's site alone, under a name that only looks like a listed one, with
  any website, or by claiming a shown venture whose founders they can't see. Migration 0009
  adds `ventures.site_approved_at`, `site_approved_by` and `site_approved_by_account_id` and
  approves every live venture on show today as "migration 0009", versions untouched. Every
  venture the API sends carries `siteApproved` and `siteApprovedAt`; `siteApproved` is admin
  only (`true` approves now, again with a new time, `false` withdraws). A member's change to a
  venture's founders, a claim included, or to its name in any way but letter case and spacing
  (`approvalNameKey`, so punctuation, emoji, accents and full-width or mathematical letters
  count even though `ventureNameKey` ignores them) takes the approval away in the same write;
  their other edits keep it. Exports, imports, `db:seed` and backups
  carry the approval, and the audit log shows approvals, withdrawals and resets. In the portal,
  the venture form's shaded panel says where the venture stands and warns a member before a save
  that sends it back to an admin, admins get an "Approved for entcornell.com" box, cards show "On
  entcornell.com" or "Waiting for approval" to founders and admins, and the Admin page has an
  entcornell.com section with the ventures waiting (Approve, Open) and those changed since their
  approval (Looks fine, Take off). The number waiting shows next to Admin in the nav.
- The portal's venture form follows who owns a venture. Edit shows only on ventures whose
  `canEdit` the API sent as true. "Show on entcornell.com" sits in its own shaded panel and can
  be ticked by an admin or by a member among the founders the form will send; otherwise it says
  "Add yourself as a founder to show this on entcornell.com." Removing yourself from the
  founders of a shown venture unticks it and says why, and saving founders that leave you out
  asks first, since only they and admins can change the venture from then on. A name another
  venture already has (by `ventureNameKey`) or one with no letter or digit is refused before
  saving, and the API's name clash shows under the name. Both founders-only refusals show
  their message and reload the data.
- Admins can delete a person from their profile in the portal, after a question that says
  their account stays active with no profile until it is disabled too. The portal API README's
  steps for a member who leaves use it in place of a browser console call.
- Editing in the member portal. Members edit a professional, an interaction or a resource from
  the page that lists it, with the form filled in. A save sends only the fields that changed,
  with the record's version, and shows the API's problems under each field; when someone else
  saved first, the form loads the newest version, keeps what was typed and saves only those
  changes again. Admins get a Delete button under each edit form, the venture form included,
  that asks first and says Admin, Deleted restores it. Members also set and change their own photo on the Account page, with a
  preview before it is saved.
- The member portal signs in through the portal API: Google sign-in for members, with invite
  links and a waiting screen for new accounts, and the brother password for reading. New pages
  for ventures, professionals, lineage, matches, resources and admins, and a nav that scrolls
  sideways on phones. The old password check in the browser is gone.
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
- A `/privacy` page that says what the member portal stores, who sees it and how to ask for
  changes or deletion, linked from the footer. Four quick taps on the portrait on the home page
  open the portal.
- The Student Ventures page reads the portal's public feed: it shows the static list at once,
  then merges in the ventures members chose to show, matched by name, a feed venture filling in
  or replacing the static entry field by field. Founders are joined with " & ", the link is the
  website, else the Instagram, else the LinkedIn, and only http(s) links and images on the site
  or the feed's logos render. When the feed fails the page keeps the static list and shows no
  error. The page is now its own download, which keeps the main bundle under 500 kB.
- The portal's venture form has a "Show on entcornell.com" checkbox, ticked for a new venture,
  and an optional stage (idea, building, launched, revenue, funded), which the cards show. A new
  venture starts as active.
- A Hospitality sector (travel, stays, restaurants, bars, venues and events) in
  `portal-api/lib/schema.js`.
- Card images in `public/studentbusinesses/` for the ten portal ventures that had no logo: Bryfd,
  ENT Small Business Collective, Meridies, Oxto, Pareto, Reva, Seven48, SudsWell, Tenet and
  Wardstone. Each is the logo from the venture's own site, centered on its own colors.
- Headshots for the Xi class's cards, from the club's fall 2026 shoot:
  `public/headshots-fall2026/<FirstLast>-HeadshotFA26.webp` for 13 of its 15 members, 800 by
  1200 like the other portraits. An image edit put each person in front of the bright stone
  archway most of the other portraits stand in, and each face was checked against the original
  shot. Each card's `objectPosition` puts the face at the height it has in the other portraits'
  cards. Evan Xu was not in the shoot, so the same edit was made from their LinkedIn photo
  (`EvanXu-Headshot.webp`). JP Coogan was not in it either and has no LinkedIn photo, so their
  card shows the club's emblem until they add a photo from the portal.

### Removed

- The `/SBC` page and its footer link: the Small Business Collective no longer runs.
- Dependabot. The portal's dependencies are updated by hand at the start of each semester, as
  "Keeping it running" in `portal-api/README.md` says.
- The footer's "Member Portal" link and the privacy page's link to `/portal`, which gave away the
  secret way in. The privacy page still names the portal, and a test checks that no public page
  links to it.
- The old home page (`Home.jsx`, `EndeavorsPopup.jsx`, `EndeavorsData.js`), replaced by the
  new one.
- Colin O'Brien and Cali Bernier from the Brothers page, with their headshots.
- `AlumniData.js` and the static pitch comps in `historyData.js`: the portal reads them from
  the portal API now.

### Changed

- The member portal has its own repo, `ent-cornell/ent-portal`, and its own address,
  `portal.entcornell.com`, on the club's accounts. `/portal` and every page under it redirect
  there. `/brothers` and `/studentVentures` read its public feeds from the new address and look the
  same. The site forwards only those feeds: the rest of the API is no longer reachable here.
- The code the site and the portal both use lives in `src/shared/`, and neither imports from the
  other any more (`src/boundaries.test.js` checks it), so the portal can move to its own repo.
  `src/shared/contract.js` is the only file outside the portal that reads `portal-api/`. The
  brothers' cards bring their own styles (`BrotherCard.css`): the portal's preview of a card used
  to rely on the ones the Brothers page loads. Nothing looks different.
- The portal's Account page is two pages now, each with its own tab. Profile, the second tab, is
  where members change everything about themselves: "Edit profile" at the top instead of below
  the card, then their photo, details, contact email and card on entcornell.com, each under its
  own heading. Account, always the last tab (after Admin for admins), has only the Google account
  they sign in with and Sign out. Each page says what is on the other. "Edit your profile" on a
  member's own card and "Fill in your profile" on Match open Profile, and Profile no longer shows
  members a button to email themselves.
- Abe Zinn-Lippard's photo in the Brothers page's built-in list is the one Abe picked from the
  Fall 2026 shoot, the same as on Abe's card, under the same file name.
- The member directory's count says how it splits: under the total (150 today) it reads "65
  brothers and 85 alumni" instead of "brothers and alumni", which read as 150 alumni.
- Brothers' cards and ventures show on entcornell.com as soon as members turn them on, with no
  admin approval first, and a member's later change (a new photo, name, pledge class or email,
  or a venture's founders, name or logo) keeps them there instead of sending them back to an
  admin. Cards an edit had taken off come back on their own. The Admin page's entcornell.com
  section now reviews what is already live: it lists what is new on entcornell.com and what
  changed since an admin checked it, each with "Looks fine", "Take off" and "Open", and the
  count next to Admin is what is left to look at. The venture form loses its approval box and
  warnings, and the Account page asks a member whose card is live to add campus involvement or
  hobbies when either is missing. The check stays in the database as "Checked by an admin" and
  no longer decides what shows. No migration. `npm run db:brothers-page` no longer takes its own
  check off changed cards, and since a card it turns on now shows at once, it also leaves alone
  anyone whose card a member or an admin ever turned on or off, checked or took off (from the
  audit log), so a second run never puts back a card that was turned off.
- The portal's runbook ("Keeping it running" in `portal-api/README.md`) moves the API to the
  club's Vercel account with Vercel's claim link, since both accounts are on the Hobby plan and
  can't share a team: the Neon database goes with the project, then the club adds a Blob store
  for backups and connects git deploys, so the portal runs with only ent.cornell@gmail.com. It
  also says how whoever holds the project gets admin back. The club address is now an invited
  owner of the Google Cloud project behind sign-in, and a contact on its consent screen.
- The portrait in the recruitment section is Ezra Cornell again, drawn in characters from the
  engraving in "True and Firm" (A. B. Cornell's 1884 biography) as before Finn Clancy took his
  place, now in the same moving form: the characters around the pointer (or a tap) ripple and
  settle. Brothers found a brother's face, which turned red and angry, unprofessional on the home
  page. `finn-smile.txt` and `finn-angry.txt` are gone, and the way into the portal is the same:
  four quick taps, then one circle around his face.
- Mahin Hardaway's photo is a solo headshot from the Fall 2026 shoot in place of the crop of a
  group picture, under the same file name (`MahinHardaway-Headshot.webp`), so the portal's
  record of it stays as it is.
- Majors on the Brothers page's built-in list read the same way for everyone: full names
  ("Applied Economics and Management", not "AEM" or "Dyson"), commas between subjects, and "and"
  for "&". Asa Miller's major is Environment and Sustainability. The portal's people got the
  same names in the database.
- The headshots of Christine Zhou, Olivia Buvanova, Jad Alsouss, Lester Larbie and Raghav
  Singhal stand in the same stone archway as the Xi class's now, made from their earlier photos
  with the same image edit and kept under the same file names. Christine's and Raghav's cards had
  shown them small near the bottom of the photo.
- Graduation years for six Xi members, Elle Bryant's major, and Umang Sharma's involvements and
  hobbies in `BrothersData.js`.
- `/brothers` is a grid of square photos, four a row on a wide screen, three on a narrower one
  and two on a phone, with the name under each and one line: the e-board role on the Executive
  Board, elsewhere the major and graduation year ("Information Science '30"), and the card's
  note. The other details moved to each brother's own page, so a card no longer crops a photo to
  a wide strip or grows with its text. A card with no photo shows the club's emblem on a light
  background.
- `/brothers` loads its static list (`BrothersData.js`) only when it falls back to it, when the
  portal can't be reached in time or lists nobody, so the list no longer adds to every page's
  download and the main bundle keeps room under its 500 kB limit as classes are added. When the
  page's own files can't load either (offline, or a tab opened before a deploy), it offers a
  reload instead of an empty list.
- The way into the portal from the home page's portrait takes more than four quick taps: after
  them, one circle traced around his face within six seconds, with the mouse (just moving) or a
  finger (a drag), opens `/portal`. It counts the angle the pointer turns around the face while
  it stays in a ring around it, either way round and with some slack; leaving the ring for more
  than half a second or running out of time starts over quietly. While it waits, a drag on the
  portrait doesn't scroll the page. There is still no hint on the page.
- Fixes to the ventures filters popup. Turning a phone with the sheet open now switches between
  the sheet and the panel, with the page's scroll lock and the sheet's modal state following.
  On wide screens the panel's heading stays clear of the sticky navbar when the page scrolls to
  show it, the panel gets at least 420 px when the window has it (it showed about 141 px of
  choices in a 640 to 768 px window), or all the height under the navbar in a shorter one. Two
  quick changes to the same field both count: `change()` in `useVentureFilters.js` also takes a
  function of the pending filters. A program written into the address by hand is trimmed, cut to
  60 characters, dropped when empty, and a long chip wraps. The search box keeps what is typed in
  its own state and writes the address after, so typing fast no longer drops keys. On phones the
  sheet is modal for screen readers: `aria-modal`, with the rest of the page `inert` while it is
  open.
- The ventures filters open in a popup on both ventures pages, so the list keeps the page. On
  `/studentVentures` the row of sector buttons gives way to a search box (names, one-liners,
  founders), a Filters button with how many are on and chips for the filters that are on, each
  removable. The popup (a panel under the button, a sheet from the bottom on phones) has sectors,
  several at once, status, program, hiring when the ventures carry them, and a sort (the page's
  usual order, most recent by founded year, A to Z), with Clear all and "Show N ventures". The
  choices stay in the address as in the portal (`?sector=`, `?status=`, `?program=`,
  `?hiring=1`, `?sort=`, `?q=`), and the page reads status, founded year, programs and hiring from
  the portal's feed. The portal's Ventures page moves its Filter panel and sort into the same
  popup, with chips under the search, and keeps its address parameters. Escape, a click outside,
  × and "Show N ventures" close it, and focus goes back to the Filters button. On wide screens
  the panel fits the room under the button and the page still scrolls under it; on phones the
  page behind the sheet holds still, and a tap on the dimmed page closes the sheet without
  following the link or opening the menu under it. Removing a chip moves focus to the next chip
  or the Filters button, and Clear all keeps focus. A change made right after another builds on
  it, and an address with a sector or status no venture can have leaves it out.
- The ENT logo in the navbar links to the home page on every page, the home page's see-through
  header included, with a visible keyboard focus; it closes the phone menu and, on the home page,
  goes back to the top.
- The Student Ventures page shows exactly the ventures in the portal's public feed when it lists
  any, with every field from the feed, so a founder's edits show there and unticking "Show on
  entcornell.com" takes a venture off within a few minutes. Ventures `StudentVenturesData.js`
  names come first, in its order, the rest after them in the feed's order. The static list shows
  while the feed loads and stays when the feed fails or lists none. This replaces the merge
  that let a static entry win over the portal's, now that only a venture's founders or an
  admin can change or show it and names are unique.
- The portal's directory, connections and history come from the portal API. The directory
  gains an industry filter, and History lists pitch comps and pledge classes from the API. On
  the account page a member signed in with Google edits their own profile and confirms what was
  filled in from public sources; the brother password gets a Google button to do the same.
  `vercel.json` sends `/api/portal/*` to the portal API.
- One list of ventures (`StudentVenturesData.js`) for the Ventures page, the home page's wall and
  the portal: N1X, Hotake and Tempest join the Ventures page, and The Outdoor Wholesaler no
  longer appears twice on the wall, which always ends on a full row.
- The portal's venture options (`ventureOptions.js`) come from `portal-api/lib/schema.js` instead
  of copies, and add only what each sector covers. The status filter's Active shows only ventures
  marked active, and the old category no longer stands in for sectors.
- The sectors in `StudentVenturesData.js` match the portal's: Afritrip Advisors, both jazz clubs
  and TennisB&B are under Hospitality, and Ellie Grace, Jaden and Syndeo are updated. The
  Nishijin-Ori Mari image is renamed `NishijinOriMari.webp`.
- New photo for Mahin Hardaway, cropped from the recruitment page's group picture.
- The recruitment section shows Finn Clancy drawn in characters instead of the 3D rocket, on
  phones too. He gets angry when the pointer (or a tap) touches him, and calms down after.
  three.js, gsap and the 3D models are gone, about 1 MB of JavaScript less.
- "A year at ENT" no longer pins the page: the strip slides by itself in a loop and
  can be swiped or dragged.
- Alumni moved from the Brothers page to the member portal.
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

- **Connections in the portal** (`/portal/connections`): a graph of who shares interests,
  ventures, majors, pledge class, class year and e-boards. The directory is now a list by year,
  class or name with each person's ventures, and opening someone shows who they have most in
  common with.
- **Member portal at `/portal`**, behind a shared password: a directory of every brother and
  alum with search and filters (status, year, class, major, and location once there is data),
  past e-boards since Fall 2025, pitch comps and an account page.
- Pledge classes of 15 alumni, recovered from earlier versions of the site. Alumni now live in
  `AlumniData.js`.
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

### Security

- A member puts only a photo they uploaded themselves on their card or a venture's logo. A path
  to an image the site already shows, such as another brother's headshot, is refused as an
  unknown photo unless it is the one already there, since cards and ventures now go public as
  soon as they are saved. Admins still link any image in the site's folders.
- A person's name and pledge class can't hold hidden characters (control, zero-width, line or
  paragraph separators, or characters that show as blank), as a venture's name already couldn't:
  the Brothers page shows them as soon as they are saved.
- Only admins add or rename a pledge class. People belong to a class by its name, so a member's
  rename could move a whole class to another class's semester, which decides when its new
  members turn active. Members still edit a class's notes and order.
- `vercel.json` sends every response a `Referrer-Policy: strict-origin`,
  `X-Content-Type-Options: nosniff` and `X-Frame-Options: SAMEORIGIN` with
  `Content-Security-Policy: frame-ancestors 'self'`. It forwards `/api/portal/` paths with a
  trailing slash to the API too, and no longer answers `/api/…` paths with the site's page.
  Check Google sign-in and the API on a preview deployment before merging.
- The portal renders only http(s) links from records (ventures, profiles, professionals,
  interactions, resources), only `mailto:` links for plain email addresses, and only photos
  that are a plain site path or an upload, so a stored value can't open another scheme, add
  hidden recipients to an email or load an image from another site. Every link that opens a new
  tab has `rel="noopener noreferrer"`. The portal API now takes only plain email addresses (no
  `?`, `&`, `%`, `#`, `/` or comma).
- The Student Ventures page no longer lets a portal venture replace a card from
  `StudentVenturesData.js`: a feed venture with the same name only fills in what the static
  entry lacks, never its name, description, link or founders, since any member can edit a
  portal venture without review. The page also refuses image paths with whitespace,
  backslashes, `.` or `..` segments or encoded dots and slashes, and under `/api/` takes only
  `/api/portal/public/ventures/`, so no stored value can load an image from another site or a
  private portal route.
- A new venture in the portal starts with "Show on entcornell.com" unticked, since the public
  page names its founders. The checkbox's hint says what becomes public (name, description,
  links, logo and the founders' names), that changes take a few minutes to show, and that
  ventures the site listed before the portal stay until the club takes them off.
- Invite tokens no longer travel in URLs. Invite links are now `/portal/join#invite=…`, so the
  token after `#` never reaches a server; links with `?invite=` still work. The portal takes the
  token out of the address before its first API call, keeps it in the tab's `sessionStorage`
  until a Google sign-in uses it or the API calls it invalid, and checks it with the new
  `POST /api/portal/auth/invite { token }`, which replaces `GET /auth/invite?token=`. Every
  portal API call is sent with `referrerPolicy: "strict-origin"`.
- The brother password no longer receives a venture's pitch deck, funding or what it is looking
  for, or what a member is looking for: `portal-api/lib/schema.js` marks them members-only, so
  the API leaves them out of every response to a password session, matches included, and the
  portal stops showing the deck link and the "Looking for" row to readers.

### Fixed

- A photo that doesn't load on `/brothers` or on a brother's own page shows their headshot from
  `BrothersData.js`, or the club's emblem when that list has none, instead of a black box. The
  portal's move to its new database left uploaded photos behind, which emptied two cards. One of
  the two headshots here was older than the photo its owner had picked for their card, so it is
  now that photo. A new upload to the portal shows as before.
- CONTRIBUTING's links to the README's Update the content and Images sections open those
  sections instead of the top of the README.
- On the portal's Profile page each part says it is saved under its own button, and the profile
  form opens and closes at the top of the page, with the keyboard's focus there. "Saved" used to
  show at the top of a long page, out of view, and the focus was lost whenever the form or the
  contact email opened or closed (`useSwapFocus.js`).
- "Your details" on Profile shows what a member just saved, instead of their old skills, bio or
  links until the directory had loaded again. The form's Cancel is off while it saves, since
  pressing it never stopped the save. What went wrong with a contact email or a new Google account
  no longer stays on the page after Cancel.
- When Google's button can't load for someone already reading with a password, the portal no
  longer tells them to use the brother password.
- A tab opened before a deploy went blank when it then opened a page that loads on demand (a
  brother's page, the portal), because that page's file from the old build was gone. It now
  reloads once and gets the new build (`src/reloadAfterDeploy.js`).
- Three newsletter article links in `NewsletterData.js` started with a space.
- A card on `/brothers` with no photo shows the club's emblem whole and centered, instead of
  cropped to fill the box like a photo. The Account page's card preview does the same.
- A pledge class shows under one heading on `/brothers` however the portal spells it ("Kappa",
  "kappa class"), with its Greek letters written the usual way, instead of one heading for each
  spelling. The Account page's preview names the class the same way.
- A card that `npm run db:brothers-page` approved no longer keeps that approval after a member
  changes its name, class, photo or the email it shows through the API that served before
  migration 0011, which knows nothing of approvals. A later run of the script takes its own
  approval off any card it brought in that no longer matches the page, or that matches no entry
  on it any more, and lists them (`--dry-run` lists them only). An e-board member's class is
  checked against their class entry, on the first run too, so a board member whose portal class
  isn't the one the page lists them under waits for an admin. The
  portal README says to run the script after the deploy answers `/health`, never between the
  migration and the deploy, and to run it again if it ran earlier.
- The brother password and members no longer read the note and class order (`siteNote`,
  `siteOrder`) of a card that is not on the Brothers page. They get them only for cards on the
  site and their own profile; admins get them for everyone.
- The portal README says that the class card of an e-board member uses the e-board entry's crop,
  that a backup taken between a migration and its deploy leaves out the new fields (take a fresh
  export right after the deploy), and that a rollback to code from before migration 0011 can't
  import a newer backup as it is.
- Three venture card images read better on their tiles: Oatful's has no stray icon in its corner,
  Teks's shoe has room around it in the cards' 3:2 shape, and The Outdoor Wholesaler's logo sits on
  its green with room on each side instead of a round badge cut close.
- The Account page's card section points to Photo when the member has none, and picking a new
  photo for a card that is on entcornell.com says that saving it takes the card off until an
  admin approves it. Admin, entcornell.com shows each waiting brother's photo larger and with
  the card's crop, and the person dialog's "Save role" button is now "Save card settings", since
  it saves the note and the class order too.
- A card on `/brothers` leaves out its Year, Major/Minor, Involvements and Hobbies lines when
  they are empty, instead of showing a bare label. `BrothersData.js` has the Xi Class, all 15
  new members, so the static page the site falls back to when the portal can't be reached
  shows the Xi Class too.
- Photos straight from a phone can be uploaded. The Account page's photo and a venture's logo
  shrink a picture over 1.5 MB, or a HEIC photo where the browser opens it, to 1200 px on its
  longest side before it is sent, instead of refusing it.
- Every JPEG upload is saved again in the browser, however small, so what the camera wrote into
  it (such as where the photo was taken) never reaches the portal or a public card. Before, a
  JPEG of 1.5 MB or less went as it was. A JPEG is told by its first bytes, as the API tells it,
  so one named `.png` or `.webp` is saved again too.
- A member's new pledge class sends their approved card back to an admin, as a new name or photo
  does, so no member adds a section heading to `/brothers` alone. The Admin page and the Account
  page say so, and the Admin page says that the card's other text goes live at once and is
  listed under "Brothers changed since approval".
- A new member who came in with an invite's link or code keeps the invite's pledge class. The
  Account page's "Add my profile" form starts with it, an empty class in the form no longer
  replaces it, and the class is kept on the account (migration 0013), so signing in again before
  making a profile no longer loses it. Before, the form's empty class won and the card landed
  under "More brothers" on `/brothers`.
- On a phone the portal's nav scrolls the current tab into view again when it widens after the
  first scroll, as when the Admin tab's waiting count or the site's fonts load, so the count is
  no longer cut off at the edge. The Account page's card preview is now a labeled figure, so
  screen readers name it, and it shows the card's note.
- The Account page's Sign-in section no longer tells a member to use the brother password when
  Google's button doesn't load while they move their account, since that password can't move
  it. Focus now moves to the instructions when they start and back to "Use another Google
  account" on Cancel or once the move is done, instead of dropping to the page.
- `/brothers` from the portal's feed kept neither the static page's card notes ("Currently
  Away", "Director of Alumni Relations") nor its order within each pledge class. Cards now have
  a note and a place in their class (`siteNote` and `siteOrder`, migration 0012), which admins
  set in the person dialog, `GET /public/people` sends and the page shows as before, by class
  order and then name. `npm run db:brothers-page` brings both in from `BrothersData.js`.
- Sign-in races in the invite link and roster paths. A pending account's invite link now takes
  its use and activates the account in one transaction that holds the account and goes ahead
  only while it is still pending, as a typed code does, so a link and a code sent at once take
  one use, not one of each. Roster and link sign-ins no longer turn back on an account an admin
  disabled while they ran: the roster path links the person and activates in one transaction
  too. An invite that names a person another account already holds no longer lets anyone in
  unlinked: its code gets the usual "That code doesn't work" answer and its link leaves the
  account pending, without taking a use, and the Admin page says a person-named invite only works
  while that person is free. `POST /auth/code` answers `401` instead of the disabled `403` when
  the account is gone by the time the code is checked.
- A sign-in with the old Google account that overlaps a move to a new one (`POST /me/google`)
  no longer gets a session for the moved account or writes the old email back over the new
  one: a sign-in refreshes the account only while it still has the Google ID it was found by,
  and otherwise signs in as a newcomer. A move's `account.google` audit entry now records the
  old and new email. In linking mode the Sign-in section says how to pick another account on
  Google's button, which usually offers the one already in use. A first sign-in whose roster
  profile another account holds now uses an invite link that came with it, as a second sign-in
  already did. The invite form and the portal API README say that a disabled account still
  holds its profile, so a person-named invite won't free it; use Move a profile here instead.
- Venture logos show whole. Every venture image (the portal's venture cards, the logo preview
  in the venture form, the Admin page's entcornell.com list, and the `/studentVentures` cards
  and their dialog) goes through `VentureImage.jsx`, which decides how the image fills its box
  once it loads (`imageFit.js`). A photo still fills the box, unless it is a banner 2.4:1 or
  wider. A logo is shown whole, with even padding, when filling the box would cut its mark, as it
  did with wide wordmarks ("chor" for AnchorSmart), press it against the box's sides (Crescendo
  and TalentTap on phones), or when the mark is cut close to its edges. A logo on its own solid
  color sits on that color, and one on a gradient or in a thin frame on its edges' mean color.
  One on a transparent background sits on the beige, on near-black when the mark is light
  (Hotake and N1X were close to invisible), or on a mid gray when it has light and dark parts
  that neither would show. A tiny upload shows at no more than twice its size instead of a
  blur, and an image that reports no size shows whole. Only images on the site's own origin
  are sampled, uploads included; for any other, or when the pixels can't be read, an image far
  from the box's shape is shown whole on the beige. The image fades in once its fit is decided
  (at once with reduced motion) and shows after 2.5 seconds whatever happens, and its fit is
  decided again when the box changes shape (the public cards are square on phones). The portal
  card's box now keeps its 3:2 shape: a square image used to stretch it. The public card's hover
  color still comes from the image.
- A venture logo that fails to load shows the venture's name, as a venture with no logo does, on
  both ventures pages. Long names wrap inside the box, to three lines at most. On touch screens
  the `/studentVentures` cards drop their caption when the box already shows the name, keep a
  logo shown whole above the caption, and wrap a long name in the caption to two lines instead
  of running it past the card's edge.
- `POST /api/portal/admin/import` takes a file from `GET /admin/export` as it is. It refused the
  file's `exportedAt` field, so only `{ collections }` worked.
- One brother's photo crop on `/brothers` read `center 30`, which browsers ignore; it is now
  `center 30%`, as the portal feed already had it.
- Admin, Accounts no longer offers Remove admin or Disable on the admin's own row, which the
  API always refused; a hint says another admin has to make that change.
- Portal dialogs (venture, professional, interaction and person) give focus back to the button
  that opened them however they close, or to the page's heading when that button is gone after
  a delete.
- On a phone, the portal's nav scrolls the current page's tab into view.
- Long words in a portal venture card wrap instead of being cut off and pushing the status out.
- Form problems are easier to find: the forms go to the first field with a problem, show it as
  a sentence ("Use a link that starts with https://.") instead of the API's words, and the
  profile form asks for a name before sending anything.
- An address no route knows, such as a mistyped or outdated link, shows "Page not found" with
  the navbar, the footer and links to Home and Student Ventures instead of a blank page; under
  `/portal/` it shows inside the portal, with its nav and a link to the directory.
- Every page opens at its top: one `ScrollToTop` in the layout replaces the scroll calls each
  page made on its own, and covers pages that had none, such as Privacy and the portal. A link
  with `#` keeps its spot, and `/recruitment` opened from the event popup still scrolls to the
  event.
- The privacy page says what the portal does. It no longer says nothing in the portal is
  public: ventures marked "Show on entcornell.com" are, with their founders' names. It lists the
  Google account ID, the last sign-in time and the approval note, says sign-in records keep a
  hashed IP for 180 days and the change history (who changed which fields, with a hashed IP) is
  kept as long as the portal runs, says filled-in details are marked only for their owner, says
  how the Google name is used (sign-in, starting the profile, and as the author's name until
  there is a profile), and replaces the promise to delete an account with what leaving does
  today: the account is turned off and the profile deleted, the deleted copy stays for admins,
  backups keep copies for up to 35 days and the change history keeps the name. The portal API's
  README has the steps for an admin.
- The Student Ventures modal is a modal dialog for keyboards and screen readers: it opens with
  `showModal()`, so the page behind it is inert, focus moves to its Back button, Escape and a
  click outside still close it with its animation, and focus goes back to the card.
- An invite link opened by a brother already reading with the password is no longer lost on
  the way to `/portal`: the invite note and a Google button show at the top of the portal, and
  the Account page's Google sign-in sends the invite too, so the account joins instead of
  waiting for an admin.
- The value galleries on `/values` are even grids of 4:3 photos, cropped to fill with heads
  kept in view, instead of rows of mixed shapes with holes between them.
- The SBC page no longer scrolls sideways by a few pixels: its hero is as wide as the page
  instead of the window with its scrollbar. Its title keeps a margin at each side.
- A page shorter than the window, such as Privacy or a brother's page on a tall screen, keeps
  the footer at the bottom of the window instead of showing a white band under it.
- Opening a page that loads on demand, such as the first brother's page opened from
  `/brothers`, keeps the page on screen until the next one is ready, instead of showing an
  empty page with the footer pulled up for a moment.
- Back on a newsletter issue opened from a shared link or in a new tab goes to the list of
  issues instead of doing nothing, and a click on the dimmed area around the full screen
  newsletter closes it.
- The spotlight captions on the home page are larger and sit on a light backing, so they stay
  readable over the photos, on phones too. The home page's text links and corner links have a
  taller tap area, and the corner links fade out as soon as the photo tiles start to gather
  instead of staying over them.
- The event popup closes with Escape, waits until the home page's pinned hero has scrolled away
  so it never covers the recruitment link, scrolls inside itself on short screens, and has
  44px buttons.
- A mouse resting on the year strip or the founders reel on the home page holds it still, so a
  caption can be read.
- The two maroon section banners on `/brothers` both use capitals.
- On phones the home hero's lower spotlight photo no longer slides over the Spring 2027
  recruitment link, and in landscape the pinned hero and its year strip fit the screen.
- The newsletter page's title fits a phone screen. On a phone an issue's Prev, All Issues and
  Next buttons sit under the issue's details instead of squeezing them, and they and the
  contents links are taller tap targets.
- The closing banner on `/about` grows to fit its text on narrow phones instead of cutting it
  off.
- A venture's modal on `/studentVentures` opens at its top in landscape too, with the photo and
  the name in view, and the search field says "Search ventures", which fits a phone, as in the
  portal.
- The phone menu keeps the page behind it from scrolling, closes with Escape (focus goes back
  to the menu button) or a tap outside it, and each link fills its row as a tap target.
- On phones, an opened event on `/recruitment` has larger text with more space between lines,
  its header and tag are larger tap targets, and the Application Rounds heading has room
  above it.
- Footer links and social icons are 44px tap targets on phones.
- On `/brothers`, All brothers and a profile's email and links are taller tap targets, links in
  a note are maroon instead of the browser's blue, the major, role and note lines are a little
  larger on phones and wrap a long word instead of running off the card, a class year stays on
  the line with the major, and a card reached with Shift+Tab stays clear of the navbar.
- Coming back to the `/brothers` grid puts focus back on the card that was opened, so the next
  Tab carries on from there. Going from the grid to a brother's page and back, until the tab
  reloads, shows the feed's last list at once while it reads the feed again, instead of an
  empty grid or "Loading." first.
- The portal's Connections graph keeps names from printing over each other and circles from
  covering each other, in every view, and on a phone it is drawn narrower and taller, so its
  names stay readable.
- The portal's lineage map opens each family at its top with its first line in view, instead
  of an empty corner on a phone, and the first family's name no longer touches the map's left
  edge.
- Closing a resource's form in the portal gives focus back to the Edit or Add button that
  opened it, which also brings the list back to where it was. Tags that differ only in case,
  such as "nme" and "NME", are one group.
- While the portal's sign-in asks to wait after too many tries, typing keeps the message that
  says why the button is off, and a button that is off, the red Yes, delete included, no
  longer changes color on hover.
  Signing out opens the sign-in screen at its top.
- Admin lists the pledge classes newest first, as History does, with Save buttons of a normal
  size. A password typed differently twice shows as a red error, the audit log names every
  kind of entry instead of showing ids such as `auth.code`, and Download export has room above
  it.
- Members without a photo show the club's emblem whole in their circle in the portal and on
  the Connections graph, instead of cropped, at the circle's own size.
- Portal venture cards line up their links at the bottom of each card and the stage word with
  the tags. The links and Edit on a venture card, and Edit on an interaction, are 44px tap
  targets, and the Professionals search says "Name or company", which fits a phone.
- The add and log forms on Professionals say what is missing under each field, as the venture
  form does, instead of the browser's bubble, and a field brought into view keeps its label in
  view.
- On History, a semester's dates keep a gap from the arrow and stay on one line, and e-board
  names line up with their roles. The hints under the card fields in Admin, entcornell.com are
  plain gray text like the other forms' hints.
- On the portal's Account page, the Contact button in the preview of a brother's page shows its
  white label instead of an empty maroon pill, and Edit profile has the same gap above it as the
  buttons above it have between them. The photo and logo pickers show an outline button and the
  file's name instead of a button stuck to the top of a text box.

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
