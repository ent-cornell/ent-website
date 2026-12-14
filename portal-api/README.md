# Brothers portal API

The private backend behind [www.entcornell.com/portal](https://www.entcornell.com/portal): ENT's
directory of members and alumni, their ventures, the professional network, pitch competitions,
resources and the lineage map, plus matchmaking between brothers and contacts. Brothers browse
it with the shared chapter password; each member signs in with Google to keep their own profile
current. It also feeds the public [Student Ventures](https://www.entcornell.com/studentVentures)
page with the ventures their founders choose to show there and an admin approved.

> [!IMPORTANT]
> No member data lives in this repository, which is public. Records exist only in the database
> and reach a browser after the server checks who is asking, except the public fields of the
> ventures their founders mark "Show on entcornell.com" and an admin approved (see
> [Public feed](#public-feed)). Exports and
> seed files stay outside the repo (`npm run db:export` refuses to write inside any git working
> tree).

## Contents

- [Architecture](#architecture)
- [Run it locally](#run-it-locally)
- [Tests](#tests)
- [Configuration](#configuration)
- [Security model](#security-model)
- [Who can do what](#who-can-do-what)
- [Signing in](#signing-in)
- [API](#api)
- [Data model](#data-model)
- [Operations](#operations)
- [Keeping it running](#keeping-it-running)

## Architecture

```mermaid
flowchart LR
    browser(["Browser on www.entcornell.com/portal"]) -->|"/api/portal/*"| site["ENT site (Vercel)<br/>external rewrite"]
    site -->|proxy| api["portal-api (Vercel Functions)<br/>api/router.js"]
    api --> db[("Hosted Postgres<br/>DATABASE_URL")]
```

In production this folder is its own Vercel project (`ent-portal-api`, Node 24). Every request
lands in one function, [`api/router.js`](api/router.js), through the two rewrites in this
folder's [`vercel.json`](vercel.json). The site's project forwards `/api/portal/*` to it with an
external rewrite (added to the root `vercel.json` at launch), so the browser only ever talks to
`www.entcornell.com` and the session cookie stays first-party. The database is hosted Postgres,
reached through `DATABASE_URL`.

Locally, [`server.js`](server.js) serves the same handler on `http://localhost:3001/api/portal`,
the site's Vite dev server proxies `/api/portal` to it, and Postgres 18 runs in Docker
([`compose.yaml`](compose.yaml): container `ent-portal-db` on `127.0.0.1:5433`, data in the
volume `ent-portal-pgdata-18`), the same major version as the hosted production database.

| Path                                                   | What it holds                                                    |
| ------------------------------------------------------ | ---------------------------------------------------------------- |
| `api/router.js`                                        | The Vercel Function: one named export per HTTP method            |
| `server.js`                                            | The local dev server (`npm run dev`)                             |
| `lib/app.js`, `lib/routes.js`                          | The request pipeline and the table of every endpoint             |
| `lib/handlers/`                                        | The endpoints, one file per area                                 |
| `lib/auth/`                                            | Passwords, sessions, Google tokens, sign-in decisions, limits    |
| `lib/store/`                                           | The only code that speaks SQL (`createStore`)                    |
| `lib/schema.js`                                        | The data contract, also imported by the site's forms             |
| `lib/validate.js`, `lib/access.js`, `lib/serialize.js` | Input checks, who may do what, what each viewer sees             |
| `lib/match.js`, `lib/lineage.js`                       | Matchmaking scores and the lineage tree, pure functions          |
| `lib/backup.js`, `lib/blob.js`                         | The daily backup to the private Blob store, and its blob client  |
| `db/migrations/`                                       | SQL migrations, applied in filename order                        |
| `public/robots.txt`                                    | The only static file, so Vercel serves no source as files        |
| `scripts/`                                             | The `db:*` scripts and `hash-password`                           |
| `test/`                                                | `api/` (in memory), `store/` and `e2e/` (Postgres), script tests |

## Run it locally

You need Node 24 and Docker (Docker Desktop or colima).

```sh
cd portal-api
npm ci
npm run db:up                # Postgres 18 in Docker; waits until it accepts connections
npm run db:migrate           # creates the tables in the dev database ent_portal
cp .env.example .env.local   # then fill in what you need (Configuration, below)
npm run dev                  # http://localhost:3001/api/portal, restarts on save
```

In a second terminal, run `npm run dev` from the repo root: the site starts on
`http://localhost:3000` and proxies `/api/portal` to port 3001, as production will.
`curl http://localhost:3001/api/portal/health` answers `{"ok":true,"db":true}` once the
database is reachable.

To sign in with the brother password locally, run `npm run hash-password` (it asks for the
password twice and prints `scrypt:…`) and set the result as `PORTAL_PASSWORD_HASH` in
`.env.local`. Without `PORTAL_SESSION_SECRET`, local sessions last until the server restarts.

| Command                       | What it does                                                                                   |
| ----------------------------- | ---------------------------------------------------------------------------------------------- |
| `npm run dev`                 | The API on port 3001 (`PORT`), restarting on save                                              |
| `npm test`                    | Every test; needs the container                                                                |
| `npm run db:up`               | Starts the Postgres container                                                                  |
| `npm run db:down`             | Stops it; the data stays in the volume                                                         |
| `npm run db:migrate`          | Applies new migrations to `DATABASE_URL` (default: the container)                              |
| `npm run db:seed -- <file>`   | Imports an export-shaped file into `DATABASE_URL`, upserting by id                             |
| `npm run db:export -- <file>` | Writes every record to a private file outside any git working tree                             |
| `npm run db:reset -- --yes`   | Drops and rebuilds the local dev database `ent_portal`, nothing else                           |
| `npm run db:brothers-page`    | Brings the static Brothers page's people into `DATABASE_URL` ([Brothers page](#brothers-page)) |
| `npm run db:psql`             | A `psql` shell in the container                                                                |
| `npm run hash-password`       | Prints the scrypt hash of a password, for the environment variables                            |

## Tests

`npm test` runs two vitest projects:

- `api` tests the HTTP layer on an in-memory store with a controllable clock. It needs nothing
  else: `npx vitest run --project api`.
- `db` tests the store, the scripts and end-to-end flows that drive the handler behind
  `api/router.js` against Postgres. Its global setup creates and migrates `ent_portal_test` in
  the container (rebuilding it when a migration changed), every case starts from empty tables,
  and files run one at a time. It refuses any database whose name doesn't end in `_test`, so
  the dev database `ent_portal` is never touched.

`test/store/contract.test.js` runs the same scenarios on the in-memory store and on Postgres
and requires identical results, refusals included, so the fast tests can't drift from the
database.

`TEST_DATABASE_URL` points the tests at another server. CI does that with a `postgres:18-alpine`
service container (job `portal-api` in `.github/workflows/ci.yml`). The root `npm run check`
lints, formats and dead-code-checks this folder but leaves its tests to that job.

## Configuration

| Variable                     | Needed             | What it is                                                                                                                                                                                                                 |
| ---------------------------- | ------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `DATABASE_URL`               | production         | Postgres connection string. Locally it defaults to the container, `postgres://ent:ent@127.0.0.1:5433/ent_portal`. On Vercel it must ask for TLS (`?sslmode=require` or `verify-full`) unless the host is the same machine. |
| `PORTAL_SESSION_SECRET`      | production         | At least 32 random bytes that sign session cookies and key the hashes of invite codes (`openssl rand -base64 48`). Changing it signs everyone out and stops the codes made before (their links keep working).              |
| `PORTAL_PASSWORD_HASH`       | production         | scrypt hash of the shared brother password, from `npm run hash-password`.                                                                                                                                                  |
| `PORTAL_ADMIN_PASSWORD_HASH` | optional           | scrypt hash of the break-glass admin password.                                                                                                                                                                             |
| `GOOGLE_CLIENT_ID`           | for Google sign-in | The OAuth web client id ([setup](#set-up-google-sign-in)). Without it, `POST /auth/google` answers `503 google_not_configured`.                                                                                            |
| `PORTAL_ALLOWED_ORIGINS`     | optional           | Comma-separated origins allowed to write. Default `https://www.entcornell.com` and `https://entcornell.com`, plus `http://localhost:3000` and `http://127.0.0.1:3000` outside Vercel.                                      |
| `PORTAL_PUBLIC_URL`          | optional           | The site's address, used in invite links. Default `https://www.entcornell.com`.                                                                                                                                            |
| `CRON_SECRET`                | for backups        | At least 16 random letters and digits (`openssl rand -hex 32`). Vercel Cron sends it to `GET /cron/backup`, which refuses every request while it is unset or shorter (and logs that once per cold start).                  |
| `BLOB_READ_WRITE_TOKEN`      | for backups        | Set by Vercel when the private Blob store `ent-portal` is connected to the project. The SDK signs in with it, or with the project's OIDC token when `BLOB_STORE_ID` is also set.                                           |
| `PORT`, `HOST`               | local only         | Where `npm run dev` listens. Default `3001` on `127.0.0.1`.                                                                                                                                                                |
| `TEST_DATABASE_URL`          | tests only         | Where the tests run. The database name must end in `_test`.                                                                                                                                                                |

[`.env.example`](.env.example) lists them. `npm run dev` loads `.env.local` and `.env` from this
folder when they exist (git ignores both); on Vercel, set them in the project's settings.

On Vercel (where `VERCEL` is set), a missing or malformed `DATABASE_URL`, `PORTAL_SESSION_SECRET`
or `PORTAL_PASSWORD_HASH` makes every request but `GET /health` answer `500 server_error` (health
answers `503` with `ok: false`), and the function logs the variable's name, never its value. So
does a `DATABASE_URL` that would reach another machine without TLS: no `sslmode`, or `disable`,
`allow` or `no-verify` (pg checks the certificate for `prefer` and `require`). A password changed
from the admin page is stored in the database and wins over the environment variable from then on.

## Security model

| Concern              | How it is handled                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| -------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Reading              | The shared **brother password** reads the portal and nothing more: no writes, no hidden people, and no members-only fields (people's emails, NetIDs and what they are looking for; ventures' pitch decks, funding and what they are looking for; contacts' emails and notes), anywhere in a response. Matches it asks for are scored without them, so they never show through a reason either. For everyone but admins (the brother password, pending accounts and members) the API answers as if the people they can't see did not exist: hidden people other than a member's own profile, and deleted people. No response links to them (a big, founders, owners, people at an interaction, a placement's team), names them as a record's author or passes a family name down through them, `GET /photos/:id` doesn't serve their photo (even when another record links the same upload), and a write that links to one, or to their photo, is refused exactly as an unknown id would be. Two refusals can still give one away (see [Who can do what](#who-can-do-what)). Admins see and write the data as it is.                                                                                                                                                 |
| Writing              | Each member signs in with **Google**. The account is let in when its email (or the NetID of a `@cornell.edu` address) is on the roster and Google hosts that address, with an invite link, or, once signed in, by typing the invite's code (`POST /auth/code`); anyone without one waits as pending until an admin approves them. Only admins set the email or NetID of a profile that isn't their own, and enrichment can't fill them in.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| Admins               | Accounts with the `admin` role. The **admin password** is a break-glass path for setting up the first admin accounts (12-hour sessions).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| Sessions             | An HMAC-signed cookie, `ent_portal`: `HttpOnly`, `Secure` (except plain-http localhost), `SameSite=Strict`, `Path=/api/portal`, 30 days. Account sessions reload the account on every request, so disabling or demoting takes effect at once. A password login also sets `ent_portal_known` (signed the same way under its own label, `Path=/api/portal/auth/login`, one year): it marks a browser that signed in with the current brother or admin password and grants nothing but skipping the overall login limit for that password.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| Signing everyone out | Changing a password from the admin page stores the new hash and bumps a session epoch that every cookie carries, in one transaction. A brother or admin password session also carries a keyed digest of the hash it signed in with, so a new hash set in the environment ends the old password's sessions too. Rotating `PORTAL_SESSION_SECRET` signs everyone out.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| Passwords            | Stored only as scrypt hashes (`scrypt:N:r:p:salt:hash`) and compared in constant time.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| Guessing             | Password logins: 10 failures per 15 minutes per address and 300 overall, and 30 attempts per address right or wrong, then `429` with `Retry-After`. A browser that signed in before with the current password skips the overall limit for that password (an admin browser for both), so a flood of guesses from many addresses can't lock out the people who know it. Google sign-ins that don't end in an active session: 30 per 15 minutes per address. Invite checks: 30 per 15 minutes per address. Invite codes: 5 tries per 15 minutes per account, right or wrong, and 20 tries an hour per address that don't work (a code that works gives the address its try back, so a chapter typing one code on one network isn't blocked, and tries the account limit turns away don't count, so one account can't block its network). New approval notes: 5 a day per account. A member's changes to their own email or NetID: 5 per 24-hour window, which starts at the first change. Moving an account to another Google account: 5 tries an hour per account, right or wrong. Photo uploads: 20 and 10 MB a day per member. An IPv6 address counts by its /64. Addresses are stored only as an HMAC.                                                             |
| Google tokens        | Verified against Google's keys: issuer, audience (`GOOGLE_CLIENT_ID`), RS256, expiry and `email_verified`. The roster trusts an email only when Google hosts it: Gmail, or a Google Workspace domain (the `hd` claim) such as cornell.edu. Only the first rejected token of each 15 minutes is audited; the rest are counted.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| Invite links         | 32 random bytes, shown once; only their SHA-256 is stored. They expire (1 to 60 days), have a use limit (1 to 500), can be revoked, and are used up atomically. An admin invite names its person, works once and lasts at most 2 days, and an admin account's open invites are revoked when it stops being an admin. A member invite also has a code: 8 characters from Crockford's base32 (40 random bits), shown once like the link. Its 40 bits are too few for a plain SHA-256, which anyone holding a copy of the database could reverse by trying every code, so only an HMAC-SHA256 keyed with `PORTAL_SESSION_SECRET` is stored. The code and the link share the invite's expiry, revocation and uses. An invite that names a person works only while no other account holds that person: otherwise its link leaves the account pending and its code doesn't work, and no use is taken. Every code that doesn't work, for whatever reason, gets the same answer; the reason goes to the audit log, never the code. An admin invite has no code.                                                                                                                                                                                                             |
| Public feed          | `GET /public/ventures` and the logos it links to answer anyone, with no session. They carry only live ventures whose `showOnSite` a founder or an admin ticked and that an admin approved (`siteApproved`), so no member puts a venture on the club's site alone: not a new one, not one under a name that only looks like a listed one (Cyrillic or Greek lookalikes get past `ventureNameKey`), not one with any website, and not a shown one they took over by claiming it after its founders became invisible to them (a change of founders, of the other founders' names or of the name beyond case and spacing, or of the logo, sends it back to an admin). Of those ventures, only the fields the public page shows: name, one-liner, description, sectors, status, founding year, city, links, programs, awards, hiring, the logo and the founders' names. Never the deck, funding, what the venture is looking for, stage, sources, authors, versions or any id but the venture's. Founders are named as the brother password sees them: hidden and deleted members are left out, and no person id appears. A logo is served only while its venture is listed and isn't also any member's photo, so a members-only headshot never reaches the public page. |
| Public cards         | `GET /public/people` and the photos it links to answer anyone, with no session. They carry only current members (active, new members, away; never alumni, hidden or deleted people) who turned `showOnSite` on themselves (or an admin did: `showOnSite`, `showEmailOnSite` and `photoFocus` are `ownOnly`, so no member sets them on someone else's profile) and whom an admin approved (`siteApproved`). A new name, a new pledge class, a new photo, turning the email on, changing the email it shows or a member's own move from alumni back to a listed status sends the card back to an admin, and so does a delete. Of those people, only the card: name, pledge class, graduation year, majors, minors, involvement, hobbies, the e-board role and its order (`siteRole` and `siteRoleOrder`), the card's note and its place in its pledge class (`siteNote` and `siteOrder`), all four set by admins only, the photo and its crop, and the email only with `showEmailOnSite`. Never the NetID, status, bio, work, links, big, sources, authors or versions. A photo is served only while its person is listed, and not when a hidden or deleted person has the same upload.                                                                               |
| Forged requests      | Every request except `GET /health`, `GET /photos/:id`, the public feed and `GET /cron/backup` (which needs the cron secret instead) must send `X-ENT-Portal: 1`, which a cross-site page cannot. Writes also check `Origin` against the allowed list. No CORS headers: same origin only.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| Bad input            | Every write is checked against [`lib/schema.js`](lib/schema.js): unknown fields are refused, lengths capped (a value far over its limit is refused before it is cleaned), links `http(s)` only. Photos are identified by their bytes, never by the declared type.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| Mistakes             | Deletes are soft and admins can restore them. `If-Match` versions stop two editors from overwriting each other. The audit log records who changed which fields, never the values, and a member whose name starts with "Admin" is marked "(member)". Records keep who created and last changed them: the name and, for a Google account, the account and the person it is linked to. To everyone but admins, an author they can't see (hidden or deleted) shows as "A member", however long ago they wrote, and by name again once shown. A name with no account or person behind it shows as written: the admin password's, `db:seed`'s, and an import file's `createdBy` when the file carries no `createdByPersonId` (migration 0004 gave older rows the account the audit log names for them, or the one person with their name).                                                                                                                                                                                                                                                                                                                                                                                                                                |
| Logs                 | Only method, route, status, duration and an error code. Never headers, bodies or values.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| Caching              | `Cache-Control: no-store` on everything but photos (`private`, one day) and the public feeds (`public, max-age=60, s-maxage=300`, so the CDN answers most visits and a venture or a card taken off the site, or whose approval goes, leaves the feed, and the Student Ventures or Brothers page, within about five minutes; the site's own `StudentVenturesData.js` shows while its feed loads, and `BrothersData.js` and it show when their feed can't be read or lists none; the Brothers page shows no card while its feed loads, so a card turned off never shows from the static list on the way), `nosniff`, and a `default-src 'none'` CSP on JSON.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| Database             | Parameterized SQL only; table and column names come from fixed lists. Constraints and triggers enforce id formats, unique emails, NetIDs and venture names, and lineage without loops.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| Storage              | Uploads no record links to are deleted a day after they were made. Sign-in audit entries are kept 180 days, record changes for good. Rate-limit counters go two days after their window.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |

Signed-out visitors reach only `GET /health`, the public feeds (`GET /public/ventures` and its
logos, `GET /public/people` and its photos) and the `/auth/*` endpoints (session, login, Google sign-in, logout and invite checks;
`POST /auth/code` answers them `401`); `GET /cron/backup` answers only Vercel Cron's secret. A
pending account also reaches `GET /me`, `PATCH /me/request` and `POST /auth/code`; anything else
is `403 pending_approval`. A disabled account counts as signed out, and signing in again gets
`403 account_disabled`. A write with the brother password gets
`403 sign_in_required`. An admin account can't remove its own admin role or disable itself.

Everyone but admins reads the portal as if hidden and deleted people did not exist, except that a
member always sees their own profile. No big, founder, owner, team member, author or photo leads
to them (an author shows as "A member", a photo is a 404), and family names pass down only
through people the reader can see. A member can't link a record to them either: the answer is
the same as for an id that doesn't exist, even when an admin hides them while the write is
under way. Nor to an uploaded photo they didn't upload: a new value in any photo field (a
person's `photo`, a venture's `logo`) must be their own upload that no live record links yet,
else it is refused as an unknown photo (`{ "logo": "unknown photo" }`), even when a record they
see shows it. So the photo id of someone hidden or deleted since can't be put back on show, a
member's headshot can't become a public logo, and a venture's logo can't become someone's
photo, not even the former founder's who uploaded it (which would take it off the public page,
since the logo route never serves a person's photo). A photo field sent back unchanged is
kept. A site path in a photo field, for everyone, admins included, must name a file in the
site's image folders (`isSitePhoto` in `lib/schema.js`: `/images/`, `/studentbusinesses/`,
`/ventures/` and the `/headshots` folders, no `.` or `..` segment and no `//`), else it is
`400 { "photo": "not a valid photo" }`: a path like `/api/portal/photos/<id>` would load
another member's photo and skip the upload rule. Editing a list, a big or a competition's placements keeps the links the member can't
see. A list keeps them next to what was sent, so it can end up longer than a member may send;
admins can still save and import it. A big stays unless the member names another person. Each
placement sent is paired with a stored one: the row the member saw, sent back unchanged; else
the row of the same team (the same venture, venture name or team names, or a team member the
member can see); else a row with the same place that names no other team; else, when one row sent names no
team and one stored row shows no team to the member (all its team is people they can't see),
those two, so changing that row's place or prize keeps its team. It keeps that row's hidden team
members, and a stored placement left unpaired goes, with its links: renaming a team's venture or
team names counts as a new team.

Any refusal differs from a success, so two can still tell a member that someone they can't see
exists. A big that would close a loop in the lineage through someone the member can't see is
refused with
"Ask an admin to set that big." (`{ "bigId": "ask an admin" }`) rather than the loop message,
which would point at that person. An email or NetID another person already uses is refused
whether or not that person is hidden, so a member changes their own email or NetID at most 5
times in a 24-hour window (it starts at their first change). Both refusals go to the audit log as `record.refused`, with the field and the
reason, for the admins to follow up.

### Ventures

Ventures belong to their founders, because the ones shown on entcornell.com are the club's public
list. Admins (an admin account or the admin password) may change and show any venture, and only
they approve one before it shows there. For everyone else ([`lib/access.js`](lib/access.js),
`canChangeVenture` and `canShowVenture`):

- **Changing.** A venture with founders the member can see changes (`PATCH`, any field) only by
  one of those founders. Anyone else gets `403 forbidden`, "Only this venture's founders or an
  admin can change it." A venture with no founder the member can see changes by any member, who
  may claim it by adding founders (themselves, or the brothers who did found it). Founders the
  member can't see (hidden or deleted people) count as absent, as everywhere else: a venture
  whose only founder is hidden reads and changes as one with no founders, the refusal on a
  venture with a hidden founder and a listed one reads the same as on one with the listed
  founder alone, and an edit keeps the hidden founders, as for any list.
- **Showing.** After a member's `POST` or `PATCH`, `showOnSite` may be true only when the
  member's own profile is among the venture's founders. Otherwise the write is refused with
  `403 forbidden`, "Only a founder can show a venture on entcornell.com. Add yourself as a
  founder first.", and `{ "showOnSite": "founders only" }`. This holds for every write that
  leaves a venture on show, not only the one that ticks the box: a founder who removes themself
  from a shown venture, or a member who edits a shown venture that nobody founded, must take it
  off in the same change. An account with no profile can't show a venture. Taking a venture off needs
  nothing more than being allowed to change it.
- **Approval.** A venture shows on entcornell.com only once an admin approves it:
  `siteApproved` (in `lib/schema.js`, `adminOnly`, so a member who sends it gets
  `400 { "siteApproved": "admin only" }`). An admin's `true` approves it now, stamping
  `siteApprovedAt` and who approved (the admin's name, kept as `siteApprovedBy`, which only
  admins read); `true` again on an approved venture approves it anew with a new time; `false`
  takes the approval away. Nobody sends `siteApprovedAt` or `siteApprovedBy`
  (`"set by the server"`). A write by anyone but an admin that changes the venture's founders
  (adds or removes anyone, a claim included, the founders they can't see counted as kept), its
  name or its other founders (`otherFounders`, the names the public page adds to the founders)
  in any way but letter case and ASCII spacing, or its logo takes the approval away in the same write,
  so it goes back to an admin before it shows again. A venture's name and other founders can't
  hold control, format (zero-width) or line and paragraph separator characters, nor characters
  that show as blank (the Hangul fillers U+115F, U+1160, U+3164 and U+FFA0, the blank Braille
  pattern U+2800) or only change the one before them (the combining grapheme joiner U+034F and
  the variation selectors), so an admin never approves a change they can't see (`400 { "name":
"has a hidden character" }`, the same for `otherFounders`). Names are compared by
  `approvalNameKey` in `lib/schema.js` (NFC, lowercase, ASCII spaces and tabs trimmed and each
  run of them one space; any other space, such as a no-break or ideographic one, counts as a
  change), not by
  `ventureNameKey`, which ignores punctuation, symbols, emoji, accents and styled letters
  (full-width, mathematical) that the public page still shows: "Clarke" to "Clark·e" goes back
  to an admin. The founders' other changes keep it and show at once, a rename that only changes
  case or spacing included. Admin writes never take it
  away unless they send `false`, and an admin's write that sends `true` approves even when it
  also changes the founders. Approving, withdrawing and a member's change that takes the
  approval away show in the audit log as a change of `siteApproved`.
- **Order.** A `PATCH` answers `404` for an unknown venture, then `403` when the member may not
  change it (before the body or `If-Match` is looked at: reloading would not help), then `400`
  for the body, then `403` for showing, then `409 version_conflict`, then the links and the name
  (`400`, `409 conflict`).
- **Concurrency.** The founders are judged on the venture as the API read it, and a member's
  change goes through only if the venture is still at that version. If someone changed it in
  between (say, claimed it), the answer is `409 version_conflict`, `If-Match` or not. A member's
  `If-Match` must name that same version: any other answers `409 version_conflict`, even a
  version the venture reaches in between, so a guessed next version can't slip a change past a
  claim.
- **Claiming for someone else.** A member may claim a venture nobody they can see founded for
  another member, by sending founders without themself. From then on only those founders and
  admins can change it, so the site asks before saving founders that leave the writer out.
- **`canEdit`, `siteApproved` and `siteApprovedAt`.** Every venture the API sends
  (`GET /bootstrap`, `GET /ventures`, `GET /ventures/:id`, `GET /match` and the answers to
  writes) carries `siteApproved` (true while an admin's approval stands) and `siteApprovedAt`
  (when, or null), set by the server from the database, and `canEdit`: whether this
  viewer may change it by the rule above, hidden founders included. It is false for the brother
  password and true for admins. The site shows its Edit button from it. Whether the "Show on
  entcornell.com" box may be ticked depends on the founders the form will send: always for an
  admin (`role` is `admin`), otherwise when the viewer's own `person.id` (from `GET /bootstrap`
  or `GET /auth/session`; null for an account with no profile) is among them. Unticking needs
  only `canEdit`. `canEdit` is the server's: a write that sends it gets
  `{ "canEdit": "set by the server" }`.

## Signing in

The site shows Google's sign-in button and sends the ID token it gets to `POST /auth/google`,
with the invite token when the page was opened from an invite link. The server picks the
account in this order:

1. **Known account** (same Google id): its email, name and picture are refreshed and it signs in.
2. **On the roster**: a person whose email matches, or whose NetID matches a `@cornell.edu`
   address, when Google hosts the address: a Gmail address, or one in a Google Workspace domain
   (the token's `hd` claim) such as cornell.edu. The new account is an active member linked to
   that profile. If another account already holds the profile, it waits as pending with the
   note "profile already linked". Any other address can back a Google account without Google
   vouching for it today, so a match on one waits as pending with the note "on the roster, but
   Google doesn't host this email" (decision `roster_unconfirmed`) unless an invite comes with
   it. An email or NetID still listed in `enrichedFields` never matches.
3. **Invite**: a valid invite is used up and the account becomes active with the invite's role,
   linked to the invite's person when it names one. An invite whose person another account
   already holds lets nobody in: the account stays pending, no use is taken, and the audit entry
   says `inviteRefused: "person_taken"`. An invite with no person leaves the member to create a
   profile with `POST /me/profile`, which starts as a new member of the invite's pledge class.
   The class is kept on the account (`accounts.invite_pledge_class`, migration 0013) when the
   link or code is used, so it survives signing in again, and `GET /me` gives it to the account
   as `account.invitePledgeClass` for the site's form to start with. A body whose `pledgeClass`
   is empty keeps the invite's class.
4. **Anyone else**: a pending account. The person explains who they are with
   `PATCH /me/request`, and an admin approves, links or disables the account.

A pending account goes through steps 2 and 3 again at every sign-in, so adding someone's email
to their profile or sending them an invite is enough to let them in. A first sign-in without a
roster match starts as a pending account too, which the invite then lets in. Each way in is one
transaction that holds the account row and only goes ahead while the account is still pending:
the roster links the person and activates (`store.accounts.activateFromRoster`), and an invite
link takes its use, activates and links the invite's person (`store.invites.redeemLink`) exactly
as a typed code does. So an account an admin disables meanwhile stays disabled
(`403 account_disabled`), and a link and a code sent at once from one account take one use
between them. Every decision lands in the audit log, without token contents.

A pending account can also type an invite's code instead of opening its link: `POST /auth/code`
with `{ "code": "7KQ2-M9XD" }`. The code is matched without regard to case, hyphens or spaces
(full-width characters are read as plain ones, and the invisible characters copy-paste can add
are dropped), and Crockford's look-alikes count as the digits they stand for (O as 0, I and L as 1). If it
belongs to a member invite that is live (not expired, not revoked, uses left), the account
becomes active at once exactly as in step 3: a use is taken, the account is linked to the
invite's person when it names one, and the answer is the session (`decision: "invite"`)
with a new cookie that carries the invite, so `POST /me/profile` starts in its pledge class.
The use is taken and the account made active in one transaction that holds the account row and
only goes ahead while it is still pending, so several tries sent at once from one account take
one use (the others get `409`), and an account an admin disables meanwhile stays disabled
(`403 account_disabled`, and the use is not taken). An account gone by then gets `401`.
Every other code, malformed or unknown, expired, revoked, used up, or naming a person another
account holds, gets
`400 invalid` with "That code doesn't work. Check it with whoever sent it." and
`{ "code": "doesn't work" }`. Only a pending Google account may send one: signed out (or
disabled) is `401`, the brother password `403 sign_in_required`, the admin password
`403 forbidden` and an active account `409 conflict`. Each try is audited as `auth.code` with
`{ result, reason }` (`reason` is `person_taken` for an invite whose person someone else holds)
or, when it works, `{ result: "redeemed", inviteId, personId }`, never the code.

### Moving to another Google account

An active member can move their portal account to another Google account, for example a
personal Gmail before they lose a school one: on the Account page they sign in to the new
Google account with Google's button, and the site sends its ID token to `POST /me/google`
with `{ "credential": "…" }`. The token is verified exactly as at sign-in (Google's keys,
issuer, audience, expiry and a verified email), and in one transaction that holds the account
row its Google subject, email, name and picture become the new account's. The account keeps its
id, profile, role and session; the old Google account no longer signs in to it (signing in with
it again starts a new pending account). The answer is `{ account }`.

Only the account's own Google session can do it: the brother password gets
`403 sign_in_required`, the admin password `403 forbidden`, a pending account
`403 pending_approval` and signed out `401`. A token that fails the checks is `400 invalid` with
`{ "credential": "didn't work" }`; the Google account the member already uses is `400` with
`{ "credential": "same account" }`; one another portal account has (pending ones too) is
`409 conflict`, "That Google account already has its own portal account. Ask an admin to move
your profile to it.", since that is what an admin does ([When a member loses their Google
account](#when-a-member-loses-their-google-account)). An account an admin disables meanwhile
gets `403 account_disabled` and is not moved. Every try counts (5 an hour per account) and is
audited as `account.google` with `{ result, reason }`: `switched`, `rejected` or `refused`, never
the token. A switch also records the old and new email as `from` and `to`, so the log shows
where the account went.

## API

Base path `/api/portal`. JSON in and out: JSON bodies need `Content-Type: application/json`.
Every request except `GET /health`, `GET /photos/:id`, the public feed and `GET /cron/backup`
(which needs the cron secret instead) sends `X-ENT-Portal: 1`. Admin-password sessions may send
`X-Portal-Actor: <name>` to sign their changes (at most 80 characters); other sessions are named
after the member.

### Session

| Method and path     | Who             | Body                      | Response                                                                                                                    |
| ------------------- | --------------- | ------------------------- | --------------------------------------------------------------------------------------------------------------------------- |
| `GET /health`       | anyone          |                           | `{ ok, db }`; `503` with `db: false` until Postgres answers with the newest migration                                       |
| `GET /auth/session` | anyone          |                           | `{ authenticated, kind, role, status, account, person, expiresAt, features }`, never a 401                                  |
| `POST /auth/login`  | anyone          | `{ password }`            | The session, as above, and the cookie                                                                                       |
| `POST /auth/google` | anyone          | `{ credential, invite? }` | The session plus `decision`: `existing`, `roster`, `roster_taken`, `roster_unconfirmed`, `invite` or `pending`              |
| `POST /auth/logout` | anyone          |                           | `{ authenticated: false, … }` and the cookie cleared                                                                        |
| `POST /auth/invite` | anyone          | `{ token }`               | `{ valid, reason, label, pledgeClass, expiresAt }`, without using the invite up. The token goes in the body, never in a URL |
| `POST /auth/code`   | pending account | `{ code }`                | The session plus `decision: "invite"`, and the cookie; `400` for any code that doesn't work ([Signing in](#signing-in))     |

`kind` is `password`, `account` or `admin`; `role` is `reader` (brother password), `member` or
`admin`; `status` is `pending` or `active`. `features` says whether Google sign-in is configured
and gives the client id the button needs.

### People on entcornell.com

A member's card on the public [Brothers](https://www.entcornell.com/brothers) page follows the
venture rules, on their own profile:

- **Showing.** `showOnSite` (false unless set) puts the card in the [public feed](#public-feed)
  once an admin approved it. `showEmailOnSite` adds their email and a Contact button, and
  `photoFocus` (0 to 100, null for the middle) moves the card's crop from the photo's top to its
  bottom. The three are `ownOnly` in `lib/schema.js`: a member sets them on their own profile
  (`PATCH /me/profile`, or `POST /me/profile` for a new one) and admins on anyone; a member who
  sends them in `POST /people` gets `400 { "showOnSite": "admin only" }`. Turning `showOnSite`
  off takes the card off at once (the feed and the CDN within about five minutes).
- **Approval.** `siteApproved` works as for ventures: only admins send it, `true` stamps
  `siteApprovedAt` and `siteApprovedBy`, `false` takes it away. A write by anyone but an admin
  that changes the name or the pledge class in any way but letter case and ASCII spacing
  (`approvalNameKey`; the class names a section heading on `/brothers`), the photo, turns `showEmailOnSite` on, changes the email while it is on, or moves `status` from
  alumni back to a status the page lists takes the approval away in the same write. Other
  changes keep it: a member's new graduation year, majors, minors, involvement or hobbies go
  live at once, and the Admin page lists the card under "Brothers changed since approval". Deleting a person takes the approval away too, so a restored card waits for
  an admin again. Approving, withdrawing and a change that takes the
  approval away show in the audit log as a change of `siteApproved`.
- **E-board.** `siteRole` (the role the card shows, such as President, at most 60 characters)
  and `siteRoleOrder` (0 to 999, lowest first) are `adminOnly`.
- **Note and class order.** `siteNote` (a line the card shows above the name, such as
  "Currently Away" or "Director of Alumni Relations", at most 60 characters) and `siteOrder`
  (where the card comes in its pledge class, 0 to 999, lowest first; cards without one come
  after, by name) are `adminOnly` (migration 0012). Like the role, they don't take an approval
  away: only admins change them. They are also `cardOnly`: in `GET /people` and every other
  record the API sends, the brother password and members get them only for a card that is on
  the Brothers page today and for their own profile; admins get them for everyone. A note on a
  card that is off the site, waiting or held back stays between admins and that member.
- **Reading.** Every person the API sends carries `siteApproved` and `siteApprovedAt`, like a
  venture; `siteApprovedBy` only reaches admins.

### Own account and profile

| Method and path     | Who             | Body                 | Response                                                                                                          |
| ------------------- | --------------- | -------------------- | ----------------------------------------------------------------------------------------------------------------- |
| `GET /me`           | signed in       |                      | `{ account, person }`, both null for the passwords                                                                |
| `POST /me/profile`  | member          | the profile's fields | `201 { account, person }`: a new person linked to the account, marked as reviewed; `409` when the account has one |
| `PATCH /me/profile` | member          | the fields to change | `{ person }`; same rules as `PATCH /people/:id`                                                                   |
| `POST /me/review`   | member          |                      | `{ person }` with `reviewedAt` set and `enrichedFields` emptied                                                   |
| `PATCH /me/request` | pending account | `{ note }` (max 500) | `{ account }`; at most 5 new notes a day, and resending the same note changes nothing                             |
| `POST /me/google`   | member          | `{ credential }`     | `{ account }`, now on the Google account of that ID token ([Moving](#moving-to-another-google-account))           |

### Reading

| Method and path               | Who    | Response                                                                                                                                                                                           |
| ----------------------------- | ------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `GET /bootstrap`              | reader | `{ kind, role, status, account, person, people, ventures, contacts, interactions, competitions, resources, classes, lineage, announcement, suggestedNextClass, serverTime, features }`             |
| `GET /lineage`                | reader | `{ nodes: [{ id, name, pledgeClass, status, bigId, family, depth, rootId, photo }], families: [{ name, rootIds, size }] }`                                                                         |
| `GET /match?personId=&limit=` | reader | `{ person, people: [{ personId, score, reasons }], contacts: [{ contactId, score, reasons }] }`; `limit` 1 to 50, default 12                                                                       |
| `GET /photos/:id`             | reader | The image, cached privately for a day. Everyone but admins gets only their own uploads and the photos of records they may see: a hidden or deleted member's photo is a 404, whatever else links it |

Matchmaking ([`lib/match.js`](lib/match.js)) is deterministic. Between people, each shared
industry or interest weighs 3, each sector of ventures both founded 2, being open to what the
other is looking for 2, and a shared skill, what the two study and an alum open to mentoring an
active brother 1 each; the same family adds 0.5. What they study is one point however much of
it matches, the same college or any shared major, with a reason naming what did. Contacts are scored on their tags,
what they can help with and their category. Reasons are short sentences such as "Both in
Fintech". Hidden people, deleted records and contacts marked do-not-contact never appear, and
families are worked out as on the viewer's lineage map, so the same-family reason never passes
through someone the viewer can't see.

### Public feed

For the public [Student Ventures](https://www.entcornell.com/studentVentures) and Brothers pages. Anyone may
call these, with no session and no `X-ENT-Portal` header; the session cookie is neither read nor
cleared, so everyone gets the same answer and the CDN can cache it.

| Method and path                 | Response                                                                                                                                                                                                                |
| ------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `GET /public/ventures`          | `{ ventures: [{ id, name, tagline, description, sectors, status, foundedYear, location, website, instagram, linkedin, programs, awards, hiring, logoUrl, founders, otherFounders }] }`, by name                         |
| `GET /public/ventures/:id/logo` | The venture's uploaded logo; `404` unless the venture is live, shown on the site, approved and has an uploaded logo that isn't also any member's photo                                                                  |
| `GET /public/people`            | `{ people: [{ id, name, pledgeClass, gradYear, majors, minors, involvement, hobbies, siteRole, siteRoleOrder, siteNote, siteOrder, photoFocus, photoUrl, email }] }`, by name; `email` is null unless `showEmailOnSite` |
| `GET /public/people/:id/photo`  | The person's uploaded photo; `404` unless the person is listed in the feed and has an uploaded photo that no hidden or deleted person also has                                                                          |

The feed lists the live ventures whose `showOnSite` is true and that an admin approved
(`siteApproved`, see [Ventures](#ventures)); a venture its founders ticked waits off the feed
until then. Its shape is the same either way, and it never carries the approval itself.
`founders` holds the names of the
founders in ENT that the brother password can see (no hidden or deleted members, no ids), in
the venture's order; `otherFounders` is the free-text line. `logoUrl` is the site path as stored
(`/images/x.webp`) when `isSitePhoto` takes it, `/api/portal/public/ventures/:id/logo` for an
uploaded logo, or null (an older stored path outside the image folders included).

The people feed is for the public [Brothers](https://www.entcornell.com/brothers) page. It lists
live people with `showOnSite` whom an admin approved (see
[People on entcornell.com](#people-on-entcornellcom)), whose status is `active`, `new_member` or
`away` (`SITE_PERSON_STATUSES`), and who aren't hidden. `photoUrl` follows the logo's rule:
the site path as stored when `isSitePhoto` takes it, `/api/portal/public/people/:id/photo` for an
upload, or null. The site lays the e-board and the pledge classes out itself. Every route here
answers with `Cache-Control: public, max-age=60, s-maxage=300`.

### Records

`:collection` is one of `people`, `ventures`, `contacts`, `interactions`, `competitions`,
`resources`, `classes`.

| Method and path                 | Who    | Body                                                                                    | Response                                                                                                      |
| ------------------------------- | ------ | --------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------- |
| `GET /:collection`              | reader |                                                                                         | `{ items }`; each venture also carries `canEdit`, `siteApproved` and `siteApprovedAt` ([Ventures](#ventures)) |
| `GET /:collection/:id`          | reader |                                                                                         | `{ item }`, a venture with `canEdit`, `siteApproved` and `siteApprovedAt`                                     |
| `POST /:collection`             | member | the record's fields; a person's `email` and `netid` are admin only                      | `201 { item }`                                                                                                |
| `PATCH /:collection/:id`        | member | the fields to change; optional `If-Match: <version>`                                    | `{ item }`, or `409 version_conflict` if it changed meanwhile                                                 |
| `DELETE /:collection/:id`       | admin  |                                                                                         | `{ ok: true }` (soft delete)                                                                                  |
| `POST /:collection/:id/restore` | admin  |                                                                                         | `{ item }`                                                                                                    |
| `POST /photos`                  | member | the image bytes: WebP, JPEG or PNG, at most 1.5 MB; a member uploads 20 and 10 MB a day | `201 { photo: "upload:<id>" }`, the value for a `photo` or `logo` field; unused uploads go after a day        |

### Admin

| Method and path                     | Body                                                                                                                                | Response                                                                                                                                |
| ----------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| `GET /admin/accounts?status=`       |                                                                                                                                     | `{ accounts }`                                                                                                                          |
| `PATCH /admin/accounts/:id`         | `{ status?, role?, personId? }` (status `active` or `disabled`); optional `If-Match`                                                | `{ account }`                                                                                                                           |
| `POST /admin/accounts/:id/move`     | `{ fromAccountId, personId }`: the profile and the account that holds it now                                                        | `{ from, to }`: `from` unlinked and disabled, `to` (`:id`) active and linked ([lost access](#when-a-member-loses-their-google-account)) |
| `POST /admin/invites`               | `{ label, pledgeClass?, personId?, role?, maxUses?, expiresInDays? }`; an admin invite needs `personId`, one use and at most 2 days | `201 { invite, token, url, code }`; the token and the code (`XXXX-XXXX`, null for an admin invite) appear only here                     |
| `GET /admin/invites`                |                                                                                                                                     | `{ invites }`, newest first, each with `valid` (usable right now) and `hasCode`                                                         |
| `POST /admin/invites/:id/revoke`    |                                                                                                                                     | `{ invite }`                                                                                                                            |
| `GET /admin/audit?limit=&beforeId=` |                                                                                                                                     | `{ entries }`, newest first; `limit` 1 to 500, default 200                                                                              |
| `GET /admin/deleted`                |                                                                                                                                     | `{ items: [{ collection, item }] }`, most recently deleted first                                                                        |
| `POST /admin/password`              | `{ kind: "brother" \| "admin", password }` (at least 8 characters)                                                                  | `{ ok: true }`; everyone is signed out and the caller gets a fresh cookie                                                               |
| `PUT /admin/settings`               | `{ announcement }`                                                                                                                  | `{ announcement }`                                                                                                                      |
| `GET /admin/export`                 |                                                                                                                                     | `{ exportedAt, collections }`: every record, deleted ones included, no secrets                                                          |
| `POST /admin/import`                | `{ collections: { people: [...], ... } }` (at most 4 MB)                                                                            | `{ imported: { people: { inserted, updated }, ... }, skipped }`; `skipped` counts records deleted in the file or in the database        |

### Scheduled

| Method and path    | Who                                                     | Response                                                                                                                                             |
| ------------------ | ------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| `GET /cron/backup` | Vercel Cron, with `Authorization: Bearer <CRON_SECRET>` | `{ ok, backup, deleted }`: the backup's pathname and how many old ones went; `401` without the secret, `500 backup_failed` (see [Backups](#backups)) |

### Errors

Errors are `{ error: { code, message, fields? } }`. `fields` maps a field to what is wrong with
it, such as `{ "bigId": "would make a loop" }` or `{ "email": "already used" }`; import errors
name the record too (`people.3.email`, or `people.p_k3x9m2q7wd.bigId` for database checks).

| Status | Codes                                                                                                                            |
| ------ | -------------------------------------------------------------------------------------------------------------------------------- |
| 400    | `invalid`                                                                                                                        |
| 401    | `unauthenticated`, `bad_password`                                                                                                |
| 403    | `forbidden` (also a venture's founders only), `sign_in_required`, `pending_approval`, `account_disabled`                         |
| 404    | `not_found` (unknown route, record or id)                                                                                        |
| 405    | `method_not_allowed`, with an `Allow` header                                                                                     |
| 409    | `conflict` (an email, NetID, class name, venture name or link already taken, or an account already approved), `version_conflict` |
| 413    | `too_large` (JSON over 256 KB, import over 4 MB, photo over 1.5 MB)                                                              |
| 415    | `unsupported_media_type` (not JSON, or a photo that isn't WebP, JPEG or PNG)                                                     |
| 429    | `rate_limited`, with `Retry-After`                                                                                               |
| 500    | `server_error` (also a configuration error), `backup_failed`                                                                     |
| 503    | `google_not_configured`                                                                                                          |

A venture name another live venture already has (by `ventureNameKey`) answers `409` with
`{ "code": "conflict", "message": "A venture with that name is already listed.", "fields": { "name": "already listed" } }`;
in an import it is a `400 invalid` naming the record (`{ "ventures.v_k3x9m2q7wd.name": "already listed" }`).
A `409 version_conflict` never has `fields`, so a form tells the two apart by `code`. The two
venture refusals of [Ventures](#ventures) are `403 forbidden`; only the one about showing has
`fields` (`{ "showOnSite": "founders only" }`).

`OPTIONS` on a known route answers `204` with an `Allow` header.

## Data model

Seven collections, defined field by field in [`lib/schema.js`](lib/schema.js), which the site's
forms import too. Each has its own table; lists of references live in join tables that keep
their order.

| Collection     | Table (and join tables)                                      | One record is…                                  | Links to                                             |
| -------------- | ------------------------------------------------------------ | ----------------------------------------------- | ---------------------------------------------------- |
| `people`       | `people`                                                     | A brother, new member or alum                   | `bigId` → people (the lineage tree)                  |
| `ventures`     | `ventures`, `venture_founders`                               | A company or project founded by members         | `founderIds` → people                                |
| `contacts`     | `contacts`, `contact_owners`                                 | A professional ENT has worked with              | `ownerIds` → people (point of contact)               |
| `interactions` | `interactions`, `interaction_contacts`, `interaction_people` | One time we worked with professionals or a firm | `contactIds` → contacts, `personIds` → people        |
| `competitions` | `competitions`, `competition_judges`                         | A pitch competition, its judges and its results | `judgeIds` → contacts, placements → ventures, people |
| `resources`    | `resources`                                                  | A useful link or document                       |                                                      |
| `classes`      | `pledge_classes`                                             | A pledge class (Theta, Iota, …, Xi, Omicron, …) |                                                      |

An `email` field takes a plain address only (letters, digits and `. _ + ' -` before the `@`, a
dotted domain after it), so a `mailto:` link built from it can't carry extra recipients, a
subject or a body. Rows saved before this rule keep their value until edited, but an import
refuses them.

A venture's `sectors` are up to three of `VENTURE_SECTORS` (AI, B2B, Consumer apps, Consumer
goods, Fintech, Healthcare, Biotech, Deeptech, Climate, Education, Hospitality, Marketplaces,
Media, Social impact), most important first; the API takes any capitalization and stores the
list's spelling. `status` is `active`, `acquired` or `closed` (`VENTURE_STATUSES`; migration 0006
set it from `stage` for ventures whose stage was acquired or closed), and `showOnSite` (false
unless set) puts the venture in the [public feed](#public-feed) once an admin approved it
(`siteApproved`); only its founders and admins can turn it on, and only admins approve
([Ventures](#ventures)). `siteApproved` is a virtual field: it has no column of its own, and
the store keeps the approval in `ventures.site_approved_at`, `site_approved_by` (a name, the
way `created_by` and `updated_by` name a writer, or an actor such as `db:seed` or
`migration 0009`) and `site_approved_by_account_id` (the approving Google account, as the
`*_by_account_id` columns keep one; null for the passwords and scripts). Migration 0009 added
them and approved every live venture on show at the time, as `migration 0009`, without
changing a version or `updatedAt`: the site's owner had picked those for the static list in
`StudentVenturesData.js`. `programs` takes any name;
`PROGRAM_SUGGESTIONS` lists the ones the forms offer (eLab, Pre-eLab, Life Changing Labs, Cornell
Tech Startup Studio, Kessler Fellows, Big Red Ventures). Migration 0005 replaced the old single
`category` with `sectors`, mapping each category to its closest sector: Health to Healthcare,
Hardware to Deeptech, Marketplace to Marketplaces, Climate & Energy to Climate, Media & Creative
to Media, Fashion, Food & Beverage and Retail to Consumer goods, Consumer and Travel to Consumer
apps, Services to B2B, the rest to the sector of the same name, and Tech and Other to none.

Two live ventures can't share a name. Names are compared by their key, `ventureNameKey(name)`
from `lib/schema.js`: `name.normalize("NFKD").replace(/[^a-z0-9]/gi, "").toLowerCase()`, so
"Café Labs", "cafe-labs" and "CAFE LABS!" are one name. NFKD also folds compatibility forms to
the letters they stand for: full-width "Ｆｒａｎ Labs", mathematical "𝐅𝐫𝐚𝐧 Labs" and circled
letters are "Fran Labs", the ligature in "Proﬁt Co" is "fi", and "Ⅸ Co" is "IX Co". A name whose
key is empty (no letter a to z and no digit, such as "!!!" or a name in another script alone) is
refused with `{ "name": "needs a letter or a digit" }`. Known gaps: letters of other scripts
that look Latin (Cyrillic "а", Greek "ο") are different letters, dropped from the key like any
other, so "Frаn Labs" with a Cyrillic "а" keys as "frnlabs" and is allowed; letters NFKD doesn't
split ("ß", "Æ", "Ł", "ø") are dropped too, so "Straße" and "Strasse" are two names. Catching
those would need a confusables table.

Migration 0007 added the key as the generated column `ventures.name_key` (null for a name
without one) with the partial unique index `ventures_name_key` on live ventures, so of two
simultaneous saves of one name only one wins. Migration 0008 rebuilds the column with NFKD,
matching `ventureNameKey`. A deleted venture's name is free; restoring it while a live venture
has that name is refused. The site imports `ventureNameKey` to warn about a clash before saving.
Each migration stops without changing anything if two live ventures share its key, and 0008
also stops if a live venture's name has no key, since the API would refuse that name on every
save and in every import of a backup (rename the venture and run it again). Run the check in
[Set up production](#set-up-production) before deploying them. Both need a UTF8 database, which
hosted Postgres is by default. Postgres keeps the key computed with its own Unicode tables
(Unicode 16 in Postgres 18), and Node 24's are Unicode 17: of all code points, only U+A7F1, new in
Unicode 17, keys differently, so it doesn't fold in the database until Postgres catches up.

A person's card on entcornell.com (migration 0011) lives in `people.show_on_site`,
`show_email_on_site`, `photo_focus` (0 to 100), `site_role`, `site_role_order` (0 to 999) and
the same three `site_approved_*` columns as ventures, which hold the virtual `siteApproved`.
Migration 0012 adds `site_note` and `site_order` (0 to 999), the card's note and its place in
its pledge class.
Migration 0011 starts everyone off the site; `npm run db:brothers-page` brings in the people of
the static page ([Brothers page](#brothers-page)).

Every record also has `id` (the collection's prefix and 10 characters, like `p_k3x9m2q7wd`),
`createdAt`, `updatedAt`, `createdBy`, `updatedBy`, `deletedAt` and `version`, which the
database bumps on every change (send it back as `If-Match`). Admins also get `createdByPersonId`
and `updatedByPersonId`: the profile of the member who wrote the record. The tables keep the
writer's person and Google account (`created_by_person_id`, `created_by_account_id` and the
`updated_by` pair); a row with no person takes the one its account is linked to now, so a
member who wrote before having a profile, or after it was deleted, is found too. Both are null
for the admin password and for `db:seed`. People also carry `claimed` (an
active account links to them), `reviewedAt` (when the member last confirmed their profile) and
`enrichedFields` (fields filled in from public sources that the member hasn't confirmed yet).
`sources` records where facts came from: `[{ kind, ref, asOf }]`.

The database enforces what must never break: id formats, references to live records, unique
emails and NetIDs among live people and unique class names (both case-insensitive), unique
venture names among live ventures (by name key), and a
trigger that refuses a big who would make a loop (yourself, or anyone below you, deleted people
included). Enum values (statuses, categories, stages) and venture sectors are checked by the API
from `schema.js`, so adding an option needs no migration.

| Table               | Holds                                                                                                                                                                                                                             |
| ------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `accounts`          | Google sign-ins: Google id, email, linked person, role (`member`, `admin`), status, how it was verified                                                                                                                           |
| `invites`           | Invite links: SHA-256 of the token, the keyed hash of a member invite's code (migration 0010; null for admin invites and older ones), label, pledge class, person, role, uses, expiry, revocation, the admin account that made it |
| `settings`          | The announcement, password hashes set from the admin page, the session epoch                                                                                                                                                      |
| `audit_log`         | Who did what and when: action, record, changed field names, refusals that could point at a hidden member, hashed IP. Sign-in entries are kept 180 days                                                                            |
| `photos`            | Uploaded photos and logos (bytes, sniffed type, size, the uploading account)                                                                                                                                                      |
| `rate_limits`       | Counters for logins, sign-ins, invite checks, invite codes, approval notes, email and NetID changes, Google account moves and uploads, per hashed IP or account                                                                   |
| `schema_migrations` | Applied migrations and their checksums                                                                                                                                                                                            |

To add a field, add it to `lib/schema.js` and write a new migration in `db/migrations/`
(`NNNN_description.sql`) that adds its column, named in snake_case. `test/store/schema.test.js`
fails until the two agree. Never edit a migration that has been applied: `db:migrate` stops when
an applied file changed.

## Operations

### Set up production

1. Create a Postgres database with a hosted provider (for example Neon through the Vercel
   Marketplace) and put its connection string in the `ent-portal-api` project as
   `DATABASE_URL`. Use the provider's pooled connection string when it offers one: each
   function instance keeps at most 3 connections.
2. Apply the migrations from your machine, before deploying code that needs them (the API never
   migrates on its own), with the direct connection string:
   `DATABASE_URL='<unpooled connection string>' npm run db:migrate` (on Neon,
   `DATABASE_URL_UNPOOLED`). Each migration holds a lock in its own transaction, which a
   transaction pooler can't keep, so `db:migrate` refuses a pooler host. On Vercel the
   connection string must ask for TLS (`sslmode=require`).

   Before running migrations 0007 and 0008 (production runs 0003 to the newest in one go),
   list the live ventures they would stop on and rename them in the portal first. Each row is a
   name key that two live ventures share (`form` `nfd` stops 0007, `nfkd` stops 0008), or, with
   an empty `key`, the live ventures whose name has no key (they stop 0008). No rows means both
   will run:

   ```sql
   select form, key, array_agg(id order by id) as ids
   from (
     select id, 'nfd' as form,
       lower(regexp_replace(normalize(name, NFD), '[^A-Za-z0-9]', '', 'g')) as key
     from ventures where deleted_at is null and name is not null
     union all
     select id, 'nfkd',
       lower(regexp_replace(normalize(name, NFKD), '[^A-Za-z0-9]', '', 'g'))
     from ventures where deleted_at is null and name is not null
   ) as keys
   group by form, key
   having (key <> '' and count(*) > 1) or (form = 'nfkd' and key = '');
   ```

   Migration 0009 approves for entcornell.com every live venture on show today, as
   `migration 0009`, so the Student Ventures page lists the same ventures after the deploy
   that starts checking approvals, and only new ones (or ones a member renames or changes the
   founders or logo of) wait for an admin. Before migrating, list the ventures production shows
   today and compare them with the ones the site's owner picked (the static list):

   ```sql
   select name, created_at, created_by from ventures
   where show_on_site and deleted_at is null order by created_at;
   ```

   Any a member added and ticked since, the migration approves too; after it, look at those on
   the Admin page and take off any that shouldn't show. Migrate before deploying that code: `GET /health` only asks
   for the newest migration the running code knows, so the code already deployed keeps
   answering on a database one migration ahead.

3. Set `PORTAL_SESSION_SECRET` and `PORTAL_PASSWORD_HASH`, and optionally
   `PORTAL_ADMIN_PASSWORD_HASH` and `GOOGLE_CLIENT_ID`.
4. Deploy the project with `portal-api` as its root directory (`npx vercel deploy --prod` from
   this folder), then check `https://<deployment>/api/portal/health` answers
   `{"ok":true,"db":true}` (`503` until the migrations have run). [`.vercelignore`](.vercelignore)
   uploads only `api/`, `lib/`, `public/` and the package and Vercel files, so `.env.local`,
   tests and dev scripts never leave the machine, and `public/` makes Vercel serve that folder
   alone as static files.
5. At launch, add the external rewrite of `/api/portal/:path*` to this project in the site's
   root `vercel.json`. Once it is live, set the repository variable `PORTAL_LIVE` to `true`
   (GitHub, Settings, Secrets and variables, Actions, Variables) so the daily health check
   starts. Until then the site answers its own page for `/api/portal/health`, and the check
   would report the portal down every day.

### Set up Google sign-in

1. In the [Google Cloud console](https://console.cloud.google.com/), pick or create a project
   and set up the OAuth consent screen (external, app name ENT Brothers Portal, the chapter's
   support email). The portal only asks for the basic `openid`, `email` and `profile` scopes,
   which need no Google review; while the app's status is Testing, only its listed test users
   can sign in, so publish it for the chapter.
2. Under Credentials, create an OAuth client ID of type **Web application** with these
   authorized JavaScript origins: `https://www.entcornell.com`, `https://entcornell.com` and
   `http://localhost:3000`. No redirect URI is needed: the button hands the ID token to the page.
3. Set the client ID as `GOOGLE_CLIENT_ID` on Vercel and in `.env.local`. It is not a secret,
   and there is no client secret to store.

### Let members in

- **Roster**: give each person an `email` or `netid` (only admins can, except on a member's own
  profile). Their first Google sign-in with that email (or `netid@cornell.edu`) links them to the
  profile right away when Google hosts the address: Gmail, cornell.edu or another Google
  Workspace domain. Anyone else on the roster waits for an invite or an approval.
- **Invites**: `POST /admin/invites` (or the admin page) returns a link like
  `https://www.entcornell.com/portal/join#invite=<token>`. The token is after `#`, so browsers never send it to a server; the site keeps it for the tab, takes it out of the address before any API call and checks it with `POST /auth/invite`. Links made before this change, with `?invite=`, still work. Use one invite per pledge class with
  `maxUses` set to the class size, or one per person with `personId` (which only works while no
  other account holds that person). Links last 14 days unless
  `expiresInDays` (1 to 60) says otherwise. The token is shown once; revoke a leaked link with
  `POST /admin/invites/:id/revoke`. An admin invite (`"role": "admin"`) is for one named person:
  it needs `personId`, works once and lasts 2 days at most. An admin account's open invites are
  revoked when it is demoted or disabled.
- **Codes**: the way in without an admin. Every member invite comes with a code (`XXXX-XXXX`),
  shown once next to its link. Tell people to sign in with Google at `/portal` and type it on
  the screen they see while pending; it lets them in at once, as the link would, and counts
  against the same uses. On the admin page, "Make a chapter code" makes one for the whole
  chapter: a member invite with no person, 500 uses and 60 days, labeled "Chapter code". Revoke
  it like any invite when it leaks or the semester ends. Rotating `PORTAL_SESSION_SECRET` stops
  every code made before (the links keep working).
- **Approvals**: for anyone without a link or a code. `GET /admin/accounts?status=pending`
  lists who is waiting, with their note. `PATCH /admin/accounts/:id` with
  `{ "status": "active", "personId": "p_…" }` approves and links them in one step;
  `{ "status": "disabled" }` shuts an account out; `{ "role": "admin" }` promotes one. An account never goes back to pending: its next sign-in would check the roster
  and invites again.

### When a member asks to leave

The privacy page (`/privacy` on the site) promises this, so follow it for every request to the
club's email:

1. On the admin page, Accounts: **Disable** their account (`PATCH /admin/accounts/:id` with
   `{ "status": "disabled" }`). They can't sign in again, and their next Google sign-in gets
   `403 account_disabled`.
2. Delete their profile: signed in as an admin, open their profile in the portal (from the
   Directory) and press **Delete** at the bottom, then **Yes, delete** (`DELETE /people/:id`,
   admins only, a soft delete). Nobody but admins sees the profile from then on, their name as
   an author shows as "A member", and they leave the founders of their ventures as everyone
   but admins sees them (and the public feed's names), so a venture with no other founder can
   then be changed by any member. Deleting the profile leaves the account alone: an account
   linked to a deleted person counts as having no profile and could make a new one, which is
   why step 1 disables it first. The question under Delete says so.
3. Reply that it is done, and say what remains (as the privacy page does): the deleted profile
   stays in the database, where admins can see and restore it (Admin, Deleted), daily backups
   keep copies for up to 35 days, and the audit log keeps their name on the changes they made.

There is no erase yet: no endpoint removes an account, a person row, their uploads or their
name from the audit log. Until one exists, the privacy page must keep saying so.

### When a member loses their Google account

Members who still have their old Google account move to a new one themselves: Account, Sign-in,
"Use another Google account" ([Moving to another Google
account](#moving-to-another-google-account)), and they change their contact email on the same
page. Tell members leaving Cornell to do both before their school account closes. For someone
who already lost access:

1. Ask them to sign in at `/portal` with the Google account they will use from now on. They
   wait as pending, or are let in with no profile if they typed a chapter code. Check who they
   are as you would for any approval.
2. On the admin page, Accounts, find that new account and press **Move a profile here**, pick
   their profile (listed with the account that holds it now), then **Yes, move it**
   (`POST /admin/accounts/:id/move` with `{ "fromAccountId": "a_…", "personId": "p_…" }`). In
   one step the new account is linked and made active, and the old one is unlinked and disabled,
   so the lost Google account can't sign in to the profile again. It is audited as
   `account.move`. It is refused when the old account no longer holds that profile (someone
   moved it meanwhile), when the new account already has a live profile or is disabled, and for
   the profile you sign in with yourself.
3. The role stays with the old account: if they were an admin, **Make admin** on the new one
   (the old account's open invites are revoked, as when an admin is demoted). Ask them to update
   their contact email on the Account page if it still names the lost address.

Don't send them a person-named invite instead: it only works while no other account holds that
profile, and a disabled account still holds its profile until it is unlinked or moved.

### Rotate passwords

Change either password from the admin page (`POST /admin/password`), for example every
semester. The new hash is stored in the database and wins over the environment variable from
then on, and everyone is signed out. To set a password through Vercel instead, run
`npm run hash-password`, update the variable and redeploy (see [Deploy](#deploy)); it applies while no password has been
set from the admin page, and the sessions of the old password end with the deploy. Rotating `PORTAL_SESSION_SECRET` signs everyone out at once, which is
the emergency switch if a cookie leaks.

### Export, import and backups

- `GET /admin/export` (the admin page's export) or `npm run db:export -- ~/ent-portal-2026-12-13.json`
  with `DATABASE_URL` set writes every record, deleted ones included, with no password hashes,
  Google ids, invite tokens or photo bytes. The script writes the file readable only by you and
  refuses any path inside a git working tree. The file holds member data: keep it private.
- `POST /admin/import` and `npm run db:seed -- <file>` take that same shape. Everything happens in
  one transaction: records are upserted by id, references and lineage are checked, and any error
  rolls back the whole file and names the records at fault. Both run the same field checks. A
  record only needs the fields it changes; a new one needs its required fields. A record the
  import inserts keeps its `createdAt`, `createdBy` with `createdByPersonId`, and (people)
  `reviewedAt`, so lists keep their order and a hidden author stays unnamed; a record that exists
  keeps its own. A venture's approval for entcornell.com comes from the file whenever it
  carries `siteApprovedAt` (a time, or null for none, with `siteApprovedBy` naming who
  approved), on new and existing ventures alike, so a restore keeps approvals. The import's
  write gives each record a new `updatedAt`, so an approval the file shows as current (its
  `updatedAt` no later than `siteApprovedAt`, or none) moves up to the import's time and the
  Admin page doesn't list the venture as changed since approval; one the file shows changed
  since keeps its time. A file may
  instead send `siteApproved` (`true` approves the venture now, by whoever imports). Whoever imports is the author of the rest, as for any edit. Files from before
  `createdByPersonId` existed still import, with author names alone, and so do files from before
  migration 0005: a venture's `category` becomes its `sectors` the way the migration maps it
  (unless the record carries `sectors` too), and an acquired or closed `stage` becomes its
  `status` as migration 0006 sets it (unless the record carries `status`). A venture whose name
  clashes with another in the file or with a live venture of another id stops the import
  (`ventures.<id>.name: already listed`); records are written in file order, so a file that
  swaps two ventures' names stops too. Writing a venture onto its own id is fine. Lists of
  people may run longer than a member may send (see [Who can do what](#who-can-do-what)). A record deleted in the database is left
  alone, whatever the file says, and counted in `skipped`: restore it first if it should come
  back. The API skips records marked deleted in the file, while `db:seed` keeps
  them deleted, so `db:seed` is the way to restore a full backup into an empty database.
- Take an export before every import, and keep the hosted provider's point-in-time restore turned
  on: it is the only copy of what [backups](#backups) leave out.
- Exports only carry the fields the running code knows. Between `db:migrate` and the deploy, the
  old code still answers `GET /admin/export` and the daily backup, so a file from that window
  leaves out the fields the new migrations added (after 0011 and 0012: `showOnSite`,
  `showEmailOnSite`, `photoFocus`, `siteRole`, `siteRoleOrder`, `siteNote`, `siteOrder` and the
  people's approvals) and can't bring those back. Take a fresh `GET /admin/export` with the new
  code right after the deploy, and restore from that one or a later one.
- A rollback of the API to code from before migration 0011 can't import a file from newer code:
  its import refuses `exportedAt` and the site fields as unknown. Remove those keys from the file
  first, or restore with the newer code. A newer import of an older file keeps the cards in the
  database, since a key the file leaves out is left as it is.

### Backups

Once a day, Vercel Cron (`crons` in [`vercel.json`](vercel.json), at 08:00 UTC; on the Hobby plan
any time in that hour) calls `GET /api/portal/cron/backup` with `Authorization: Bearer
<CRON_SECRET>`. The endpoint writes the same JSON as `GET /admin/export` to the project's Blob
store `ent-portal` with private access, as `backups/ent-portal-<UTC date and time>.json` (for
example `backups/ent-portal-2026-12-13T080512Z.json`), then deletes all but the newest 35 files
named that way. Other files in the store are never touched, and nothing is deleted unless the new
backup was saved. A failure answers `500 backup_failed` and logs one line with the stage and an
error code, such as `portal: backup failed (put:BlobStoreNotFoundError)`; Vercel does not retry,
so the next try is the next day. The run shows under the project's Cron Jobs tab (View Logs).
Vercel calls cron jobs a legacy feature that will move to Schedules; when it does, point a daily
schedule at the same path with the same secret.

Backups are only ever written with access `private`. If the store refuses that, the run fails: a
backup holds member data and must never sit in a public store.

A backup is the same as an export: every record, deleted ones included, and no accounts, invites,
settings, audit log or photo bytes. After restoring one into a new database, members sign in with
Google again and are matched to their profiles through the roster, admins are promoted again with
the break-glass admin password, and photos that were uploaded (`upload:…`) are missing until
someone uploads them again. Neon's point-in-time restore brings back everything, within its
retention window.

To download a backup, from this folder with the project linked (`npx vercel link`):

```sh
npx vercel blob list --prefix backups/ --limit 50
npx vercel blob get backups/ent-portal-2026-12-13T080512Z.json --access private \
  --output ~/ent-portal-backup.json
```

The Vercel dashboard does the same: the project's Storage tab, the `ent-portal` store, the
`backups/` folder. The file holds member data: keep it outside any git working tree, readable only
by you, and delete it when you are done.

To restore it:

- **Into an empty database** (a new one, or after a loss): migrate it, then seed it with the file.
  `db:seed` keeps deleted records deleted, so the database ends up as it was.

  ```sh
  DATABASE_URL='<unpooled connection string>' npm run db:migrate
  DATABASE_URL='<unpooled connection string>' npm run db:seed -- ~/ent-portal-backup.json
  ```

- **Into the live database** (to undo a bad edit): `POST /admin/import` with the file (the admin page
  exports but has no import). Records are upserted by id; records deleted in the file or in the
  database are skipped, so restore a deleted record from the admin page first if it should come
  back. Take an export first.

### Semester update

Member statuses move on their own as semesters end, with nobody running anything
(`lib/semester.js`, run by `lib/store/semester.js` on Postgres). Two rules, with dates in
America/New_York:

1. **End of the new member semester.** When a pledge class's semester ends, that class's new
   members (status `new_member`, pledge class equal to the class's name in any case and with
   any spacing) become active brothers. The semester comes from the class in the pledge classes collection (Admin,
   Pledge classes): Fall YYYY ends on January 1 of YYYY+1, Spring YYYY on June 1 of YYYY and
   Summer YYYY on September 1 of YYYY. A class with no semester, or one that does not read as a
   season and a year, is skipped.
2. **Graduation.** On June 1 of a person's graduation year (`gradYear`), a current member (new
   member, active or away) becomes alumni. People with no graduation year never change. This
   rule applies after the first in the same run, so a new member who graduates that day ends up
   alumni. Alumni leave the Brothers page, and their card's approval goes with the move, so if
   an admin moves someone back their card waits for approval again.

When it runs: before the first API request of each day that uses the database. There is no
cron and no setting for it. The day the rules last ran is the `semester_last_run` row in
`settings`; a run applies only the rule dates after that day, up to and including today, so
each date applies once and a missed week or year catches up on the next request. One
transaction locks that row and updates it only while it still holds the day just read, so with
several instances at once only one applies a day; an instance that finds the row locked by
another's run skips it without waiting and asks again on its next request. Each instance also
remembers the day it checked, so the day's other requests never ask the database. The run gives
up after waiting 2 seconds on a lock or running 10 seconds. A failed run is logged
(`portal: semester update failed`) and the request is served anyway; that instance tries again
on a request five minutes later. A move changes the status and the author (`semester update`),
and a move to alumni also takes away the card's approval for entcornell.com. It changes only
people still in a status the rule moves, so an admin's later change stays: a fifth-year senior
an admin moves back to active after June 1 stays active.

The very first run, on a database that never ran it, stores today and changes nobody. Statuses
before that day are the admins' to set. So deploy it before the next rule date (January 1,
June 1 or September 1), or an admin moves that class or that graduating year by hand. Restoring
an older backup or import (`POST /admin/import`) brings back the statuses it holds, and the
rules do not apply a date again once it has run: after a restore, an admin checks statuses
against the "Semester update" entries in the audit log since the backup was taken.

Every run that moves someone writes one audit entry, action `people.semester`, actor
`semester update`, with the ids moved to alumni (`details.alumni`) and to active
(`details.active`) and the dates applied (`details.dates`). The Admin page's audit log names it
"Semester update".

For it to work, people need a graduation year, and each pledge class needs a row in Admin,
Pledge classes with its semester. Only admins add or rename a class and set its semester, since
people belong to a class by its name. That section lists the
class names people carry that have no row yet and the current members with no graduation year,
and warns about a class whose semester it can't read and a class whose semester has ended while
it still has new members (someone who signed up or was restored after that date). A new class
gets the next semester it can still finish by default (Spring from December to May, Fall from
June to November), and the form warns when the semester typed has already ended.

After each January 1 and June 1 (and September 1 when there was a summer class), an admin
checks the audit log's "Semester update" entry: the right new members are active, the
graduating class is alumni, and anyone staying on (a fifth year, someone graduating late) is
moved back by hand, which then sticks. In Admin, Pledge classes, they also move by hand the
new members of a class flagged as ended, and give a graduation year to each current member
listed without one.

### Brothers page

The public Brothers page showed `src/components/BrothersData.js` until the portal could list
people. To bring that page's people into the portal once, without retyping anything:

```sh
DATABASE_URL='<unpooled connection string>' npm run db:brothers-page -- --dry-run
DATABASE_URL='<unpooled connection string>' npm run db:brothers-page
```

Run it only after the code that checks approvals is deployed and
`https://www.entcornell.com/api/portal/health` answers `{"ok":true,"db":true}`. Taking a card's
approval away when a member changes its name, class, photo or the email it shows happens in the
API, not in the database, so the API from before migration 0011 that still serves between `db:migrate` and the
deploy lets a member edit an approved card and keep the approval. If it ran before the deploy
anyway, run it again once the deploy is live: a later run takes the `brothers page` approval off
any card it brought in whose name, class or photo no longer matches the page, or that shows an
email the import itself would have left off (one that isn't the address every one of the
person's entries shows), and lists them under "approval taken off" (`--dry-run` lists them
without writing). An e-board member's class is checked against their class entry, since their e-board
entry names none. It does the same for anyone it
brought in who matches no entry on the page any more, and prints only their number, since their
names would come from the database. Text a member may change without review (year, majors,
minors, involvement, hobbies) keeps the approval, as it does in the API. A card an admin approved
since keeps its approval, and so does one a member changed through the new API: a new name,
class, photo or shown email took the approval off there already. An admin's own edit keeps the
`brothers page` approval, though, so a later run takes it off when that edit changed the card's
name, class, photo or shown email, and the admin approves it again.

It reads the file and matches each visible entry (no `hidden: true`) to one live person: by
email, then by the NetID in a `cornell.edu` email, then by the exact name; a value two people
share matches nobody. It is a one-time import: a person an earlier run brought in (the
`brothers-page` audit entries list them), or with any card choice already (`showOnSite`,
`showEmailOnSite`, `photoFocus`, `siteRole`, `siteRoleOrder`, `siteNote`, `siteOrder` or an
approval), is left as they
are, so running it again never undoes a member's opt-out or an admin's edit or "Take off".
People who are not current members (alumni, hidden) are skipped. Every other matched person gets
`showOnSite`, `photoFocus` from the entry's `style.objectPosition` (the portal keeps one crop per
person, so for an e-board member whose two entries differ, the e-board entry's crop wins), for e-board entries
`siteRole` and `siteRoleOrder` (the e-board list's order, from 1), `siteNote` from the entry's
`extra` (such as "Currently Away"), `siteOrder` from its place in its class (from 1, so each
class keeps the page's order), and the entry's image as
`photo` when they have none. `showEmailOnSite` is set only when their portal email is the one the
page shows (letter case aside); otherwise the email stays private. The approval by `brothers
page` comes only when the card the portal would show has the name, pledge class, graduation
year, majors, minors, involvement and hobbies of one of the person's entries (runs of spaces and
a page "N/A" for an empty field don't count), the photo of one of them (an e-board member has
an e-board and a class entry, which can differ) and, for an e-board member too, the pledge class
of their class entry; otherwise the card waits in
Admin, entcornell.com, where an admin sees those fields before approving. It prints counts and,
from the public file only (never from the database), the names it could not match, left waiting,
left without their email, or skipped as not current members; add or fix those people, then run
it again for anyone it hasn't brought in yet. `--dry-run` writes nothing, and `--data <file>`
reads another file of the same shape. The audit log gets one `brothers-page` entry with the
counts, the ids it brought in and the ids whose approval it took off.

The portal keeps one photo per person, while the page can give an e-board member a different
photo on their e-board card than on their class card. After the import both of that person's
cards show the portal's one photo, so the live e-board can look a little different from the
static one. To change it, an admin sets the photo in the person's profile. The same goes for the
crop: the portal keeps one `photoFocus`, taken from the e-board entry, so the class card uses the
e-board entry's crop, not its own `style.objectPosition`. An admin changes it in the person's
profile.

### Enrich profiles from public sources

Matchmaking works best with industries, interests, skills and experience filled in. An admin can
import a batch that carries only the fields being filled, where they came from, and which ones
the member still has to confirm:

```json
{
  "collections": {
    "people": [
      {
        "id": "p_k3x9m2q7wd",
        "industries": ["Fintech"],
        "interests": ["Climbing"],
        "sources": [
          { "kind": "linkedin", "ref": "https://www.linkedin.com/in/…", "asOf": "2026-12-13" }
        ],
        "enrichedFields": ["industries", "interests"]
      }
    ]
  }
}
```

Fields listed in `enrichedFields` show as unconfirmed. `email` and `netid` can't be listed: they
sign members in, so a guess must never reach them, and an email or NetID an import sets counts as
checked by an admin. Leave them out of enrichment batches. The member confirms the whole profile with
`POST /me/review`, or edits a field with `PATCH /me/profile`, which takes that field off the list.
Collect only what members would expect to see, from sources whose terms allow it (LinkedIn's
user agreement forbids scraping).

## Keeping it running

The portal has to outlive the brother who built it. Today every hosted piece sits in that
brother's personal accounts; this section says what each piece is, where it should move and what
to do once a year, so the chapter can keep it alive without them.

### Every piece

| Piece                      | Where it lives                                                                                                                                                                                                       | Owned today by                | Should move to                                                                             |
| -------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------- | ------------------------------------------------------------------------------------------ |
| Code                       | `portal-api/` in the public repo `entcornell/ent-website`                                                                                                                                                            | ENT's GitHub organization     | Stays                                                                                      |
| Hosting                    | Vercel project `ent-portal-api` (Hobby plan, Node 24), deployed by hand with the Vercel CLI                                                                                                                          | The builder's personal Vercel | ENT's Vercel team (the one that serves www.entcornell.com), with git deploys from `main`   |
| Database                   | Neon Postgres attached to the project through the Vercel Marketplace                                                                                                                                                 | The builder's personal Vercel | A Neon database installed in ENT's Vercel team                                             |
| Google sign-in client      | An OAuth web client in a Google Cloud project ([setup](#set-up-google-sign-in))                                                                                                                                      | The builder's Google account  | A Google Cloud project owned by a club Google account, with a club address as its contacts |
| Environment variables      | The project's settings on Vercel: `DATABASE_URL`, `DATABASE_URL_UNPOOLED`, `PORTAL_SESSION_SECRET`, `PORTAL_PASSWORD_HASH`, `PORTAL_ADMIN_PASSWORD_HASH`, `GOOGLE_CLIENT_ID`, `BLOB_READ_WRITE_TOKEN`, `CRON_SECRET` | The builder's personal Vercel | Move with the project                                                                      |
| Admin break-glass password | Its hash in `PORTAL_ADMIN_PASSWORD_HASH`, or in the database once changed from the admin page; the password itself with whoever set it                                                                               | The builder                   | The exec board's shared password manager, never a chat or a doc                            |
| Backups                    | The private Blob store `ent-portal`, `backups/`, the newest 35 backups ([Backups](#backups))                                                                                                                         | The builder's personal Vercel | A private Blob store in ENT's Vercel team                                                  |
| Health alerts              | [`.github/workflows/portal-health.yml`](../.github/workflows/portal-health.yml): issues labeled `portal-down`                                                                                                        | ENT's GitHub organization     | Stays; the exec board watches the repo's issues                                            |
| Dependency updates         | [`.github/dependabot.yml`](../.github/dependabot.yml): one pull request a month with the minor and patch updates of `portal-api/`                                                                                    | ENT's GitHub organization     | Stays; whoever owns the repo merges them once CI is green                                  |

### Deploy

**Now** (the builder's account, no git connection), from this folder:

```sh
npx vercel deploy --prod
```

Run `npm run db:migrate` against the unpooled connection string first when the deploy brings a new
migration ([Set up production](#set-up-production)), then check
`https://www.entcornell.com/api/portal/health`. Data scripts that rely on the new code, such as
`npm run db:brothers-page` ([Brothers page](#brothers-page)), run after that check answers ok,
never between the migration and the deploy.

**After the move** to ENT's Vercel team, connect the project to the GitHub repo
`entcornell/ent-website` with `portal-api` as its root directory and `main` as its production
branch. Every merge to `main` then deploys, and pull requests get preview deployments. The
`ignoreCommand` in [`vercel.json`](vercel.json) skips a git deploy only when there is a last
deployed commit (`VERCEL_GIT_PREVIOUS_SHA`), it is another commit than this one
(`VERCEL_GIT_COMMIT_SHA`), and nothing under `portal-api/` changed since it. Anything else
builds: a branch's first deploy (every pull request's first preview too), a redeploy of the
deployed commit, a previous commit the clone doesn't have, and a CLI deploy, which uploads no
`.git` folder. A redeploy is how new environment variables take effect, so when you redeploy
from the dashboard, uncheck "Use project's Ignore Build Step" in the Redeploy dialog all the
same. Migrations still run by hand, before merging the code that needs them.

### Move hosting and the database to the club

1. Someone with an ENT Vercel team account (a club address, two owners at least) accepts the
   transfer. In the project's Settings, General, Transfer, move `ent-portal-api` to ENT's team.
   Domains, deployments, environment variables, cron jobs and the git link move with it, with no
   downtime. Marketplace integrations (Neon) and Blob stores do not.
2. **The database**, one of two ways:
   - Transfer the Neon integration's installation to ENT's team (Vercel's "Transferring an
     Integration"), or install Neon again in ENT's team and connect the existing database to the
     project. Check that `DATABASE_URL` and `DATABASE_URL_UNPOOLED` point at it.
   - Or create a new Neon database in ENT's team, connect it to the project, run
     `npm run db:migrate` against it, and seed it with the latest backup
     ([restore](#backups)). Members sign in again; promote the admins again with the break-glass
     password.
3. **The Blob store**: transfer `ent-portal` to ENT's team (Vercel's storage transfer), or create a
   new private Blob store there and connect it to the project. Old backups stay in the old store
   until it is deleted; download the newest one first.
4. Set `CRON_SECRET` if it did not come along, redeploy with "Use project's Ignore Build Step"
   unchecked ([Deploy](#deploy)), and check that the next backup lands
   (the Cron Jobs tab, View Logs) and that health answers `{"ok":true,"db":true}`.
5. Move the Google client: create a Google Cloud project under a club Google account, set the
   consent screen up as in [Set up Google sign-in](#set-up-google-sign-in), create a new web
   client, set its id as `GOOGLE_CLIENT_ID` and redeploy as in step 4. Accounts are keyed by the Google
   account, not the client, so members keep their accounts.

### Google's rules that matter

- Google deletes OAuth clients that go unused for six months, after warning the project's owners
  and contacts by email. The client is used at every sign-in, so this only bites when nobody
  signs in for a semester and more. The project's owners and its consent screen's contact
  addresses must be club addresses someone reads, so the warning reaches the chapter.
- The consent screen must be **published** (In production): while it is in Testing, only the
  listed test users can sign in. Publishing asks for a privacy policy link, which needs a
  `/privacy` page on www.entcornell.com. The portal's scopes (`openid`, `email`, `profile`) need
  no Google review.

### When the health check fails

The daily workflow (scheduled runs need the repository variable `PORTAL_LIVE` set to `true`;
a manual run from the Actions tab always checks) opens an issue labeled `portal-down` (and comments on it while the check keeps
failing; it closes it once healthy). Open `https://www.entcornell.com/api/portal/health` and go by
what it answers:

| Answer                         | Meaning                                                                                    | What to do                                                                                                                                                                                                     |
| ------------------------------ | ------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `503 {"ok":true,"db":false}`   | The API runs, but Postgres is down, slow, or behind the code (a migration that hasn't run) | Check the Neon dashboard (suspended for its plan's limits, deleted, password changed). Run `npm run db:migrate` with the unpooled string if a deploy brought a migration. Check `DATABASE_URL` on Vercel.      |
| `503 {"ok":false,"db":false}`  | A required variable is missing or malformed                                                | The function logs on Vercel name the variable (never its value). Fix it in the project's settings and redeploy, with "Use project's Ignore Build Step" unchecked.                                              |
| `500`                          | The function crashes before it answers, or Vercel itself fails                             | Read the function's logs on Vercel. A wrong Node version (`engines` in `package.json` against the project's setting) or a failed build shows here. Roll back to the previous deployment from the dashboard.    |
| `404`, or the site's HTML page | The request never reaches the API through the site's rewrite of `/api/portal/*`            | Check that the root `vercel.json` still has the external rewrite to the API's production address, that the address is right after a move, and that the `ent-portal-api` project still exists and has a deploy. |

### Once a year

- [ ] Node: the version in `package.json` `engines` and the project's Node setting on Vercel are
      still supported (Vercel announces deprecations months ahead). Raise both, and `.nvmrc`
      at the repo root, together.
- [ ] Google client: it has been used in the last six months (members sign in every semester),
      and the Cloud project's owners and contacts are current club addresses.
- [ ] Rotate the brother password from the admin page ([Rotate passwords](#rotate-passwords)).
- [ ] A backup exists from the last two days, and it restores: download it and seed it into a
      scratch database (`npm run db:up`, then `db:migrate` and `db:seed` with
      `DATABASE_URL` pointing at a database you create for the check, dropped afterwards).
- [ ] At least two active admin accounts held by current brothers (`GET /admin/accounts`), and the
      break-glass password is in the exec board's password manager.
- [ ] The health workflow still runs: GitHub pauses scheduled workflows in a public repository
      after 60 days without activity, so re-enable it from the Actions tab when it shows as
      disabled.
- [ ] Dependabot pull requests are merged, not left open.
- [ ] After each January 1 and June 1, the audit log has a "Semester update" entry that moved
      the right people, every pledge class in Admin, Pledge classes has its semester, the
      new class is added with its semester, and that section flags no ended class with new
      members and no current member without a graduation year
      ([Semester update](#semester-update)).
