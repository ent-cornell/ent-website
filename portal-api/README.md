# Brothers portal API

The private backend behind [www.entcornell.com/portal](https://www.entcornell.com/portal): the
database of ENT's members, alumni, ventures, professional network, pitch competitions and
resources. Only brothers with the chapter password can read it.

The public site stays static. This folder is a separate [Vercel Functions](https://vercel.com/docs/functions)
project, and the site's `vercel.json` forwards every `/api/portal/*` request to it, so the
browser only ever talks to `www.entcornell.com` and the session cookie stays first-party.

```mermaid
flowchart LR
    browser(["Browser on www.entcornell.com/portal"]) -->|"/api/portal/*"| site["Site (Vercel)<br/>rewrite in vercel.json"]
    site -->|proxy| api["portal-api (Vercel Functions)<br/>api/router.js"]
    api --> blob[("Private Vercel Blob store<br/>JSON documents, photos, audit log")]
```

> [!IMPORTANT]
> No member data lives in this repository. The repo is public: data only exists in the
> private Blob store and comes back to a browser after the password is checked on the server.

## Security model

| Concern             | How it is handled                                                                                                                                                                                     |
| ------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Who can read        | Anyone with the **brother password**. Checked on the server against a scrypt hash; the password itself is never stored.                                                                               |
| Moderation          | The **admin password** (exec board) also unlocks deleting and restoring records, the audit log, export and import, hiding people, resetting edit keys and changing both passwords.                    |
| Sessions            | An HMAC-signed token in an `HttpOnly; Secure; SameSite=Strict` cookie scoped to `/api/portal`. Brothers stay signed in 30 days, admins 12 hours. Changing a password signs everyone out of that role. |
| Guessing            | Failed logins are limited per IP (10 per 15 minutes), and each failure is slowed down.                                                                                                                |
| Forged requests     | Every request except `GET /health` and photo reads must carry `X-ENT-Portal: 1`, which a cross-site page cannot send.                                                                                 |
| Bad input           | Every write is validated against [`lib/schema.js`](lib/schema.js): unknown fields are dropped, lengths are capped, links must be `http(s)`.                                                           |
| Profiles            | Adding yourself returns a private **edit key** (kept in your browser). Only that key or an admin can change a claimed profile.                                                                        |
| Mistakes, vandalism | Nothing is hard-deleted: deletes are soft and an admin can restore them. Every write lands in an audit log, and each collection is snapshotted daily before its first change.                         |
| Search engines      | `/portal` is `noindex`, and the API sends `Cache-Control: no-store` on everything.                                                                                                                    |

## Data model

Seven collections, defined field by field in [`lib/schema.js`](lib/schema.js), which the site's
forms import too.

| Collection     | One record is…                                  | Links to                                             |
| -------------- | ----------------------------------------------- | ---------------------------------------------------- |
| `people`       | A brother, new member or alum                   | `bigId` → people (the lineage map's tree)            |
| `ventures`     | A company or project founded by members         | `founderIds` → people                                |
| `contacts`     | A professional ENT has worked with              | `ownerIds` → people (point of contact)               |
| `interactions` | One time we worked with professionals or a firm | `contactIds` → contacts, `personIds` → people        |
| `competitions` | A pitch competition, its judges and its results | `judgeIds` → contacts, placements → ventures, people |
| `resources`    | A useful link or document                       |                                                      |
| `classes`      | A pledge class (Theta, Iota, …, Xi, Omicron, …) |                                                      |

Every record also has `id`, `createdAt`, `updatedAt`, `createdBy`, `updatedBy` and `deletedAt`
(set by the server). People also have `claimed` (true once someone added or claimed the
profile and got an edit key). `sources` records where a fact came from (`{ kind, ref, asOf }`),
so stale LinkedIn details can be spotted.

## Permissions

| Action                                                                  | Brother                     | Admin                  |
| ----------------------------------------------------------------------- | --------------------------- | ---------------------- |
| Read everything (except deleted records and hidden people)              | ✓                           | ✓ (also hidden people) |
| Create any record, including adding yourself                            | ✓                           | ✓                      |
| Edit ventures, contacts, interactions, competitions, resources, classes | ✓                           | ✓                      |
| Edit an unclaimed person                                                | ✓                           | ✓                      |
| Edit a claimed person                                                   | with that person's edit key | ✓                      |
| Claim an unclaimed person                                               | ✓ (gets the edit key)       | ✓                      |
| Delete, restore, hide people, reset edit keys                           |                             | ✓                      |
| Audit log, export, import, passwords, announcement                      |                             | ✓                      |

## API

Base path `/api/portal`. JSON in and out. Every request except `GET /health` and
`GET /photos/:id` sends `X-ENT-Portal: 1`. Writes may send `X-Portal-Actor: <your name>`,
which is stored as `createdBy` / `updatedBy` (at most 80 characters).

| Method and path                    | Who     | Body                                                      | Response                                                                                                                             |
| ---------------------------------- | ------- | --------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| `GET /health`                      | anyone  |                                                           | `{ ok: true }`                                                                                                                       |
| `GET /auth/session`                | anyone  |                                                           | `{ authenticated: false }` or `{ authenticated: true, role, expiresAt }`                                                             |
| `POST /auth/login`                 | anyone  | `{ password }`                                            | `{ authenticated: true, role, expiresAt }` and the cookie                                                                            |
| `POST /auth/logout`                | anyone  |                                                           | `{ authenticated: false }`, cookie cleared                                                                                           |
| `GET /bootstrap`                   | brother |                                                           | `{ role, people, ventures, contacts, interactions, competitions, resources, classes, announcement, suggestedNextClass, serverTime }` |
| `GET /:collection`                 | brother |                                                           | `{ items }`                                                                                                                          |
| `GET /:collection/:id`             | brother |                                                           | `{ item }`                                                                                                                           |
| `POST /:collection`                | brother | the record's fields                                       | `201 { item }`; people with `"claim": true` also get `editKey`                                                                       |
| `PATCH /:collection/:id`           | brother | the fields to change                                      | `{ item }`; a claimed person needs `X-Edit-Key` unless admin                                                                         |
| `DELETE /:collection/:id`          | admin   |                                                           | `{ ok: true }` (soft delete)                                                                                                         |
| `POST /:collection/:id/restore`    | admin   |                                                           | `{ item }`                                                                                                                           |
| `POST /people/:id/claim`           | brother |                                                           | `{ item, editKey }`, or `409` if already claimed                                                                                     |
| `POST /photos`                     | brother | image bytes (`image/webp`, `jpeg`, `png`, at most 1.5 MB) | `201 { photo: "upload:<id>" }`                                                                                                       |
| `GET /photos/:id`                  | brother |                                                           | the image                                                                                                                            |
| `GET /admin/audit?limit=200`       | admin   |                                                           | `{ entries }`, newest first                                                                                                          |
| `GET /admin/deleted`               | admin   |                                                           | `{ items: [{ collection, item }] }`                                                                                                  |
| `POST /admin/password`             | admin   | `{ kind: "brother" \| "admin", password }`                | `{ ok: true }`; that role's sessions end                                                                                             |
| `POST /admin/people/:id/reset-key` | admin   |                                                           | `{ editKey }`                                                                                                                        |
| `PUT /admin/settings`              | admin   | `{ announcement }`                                        | `{ announcement }`                                                                                                                   |
| `GET /admin/export`                | admin   |                                                           | `{ exportedAt, collections }`, deleted records included                                                                              |
| `POST /admin/import`               | admin   | `{ collections: { people: [...], ... } }`                 | `{ imported: { people: n, ... } }`; upserts by `id`                                                                                  |

`:collection` is one of `people`, `ventures`, `contacts`, `interactions`, `competitions`,
`resources`, `classes`.

Errors are `{ error: { code, message, fields? } }` with the matching status: `400 invalid`
(with `fields`), `401 unauthenticated`, `401 bad_password`, `403 forbidden`, `404 not_found`,
`409 conflict`, `413 too_large`, `429 rate_limited` (with `Retry-After`), `500 server_error`.

## Storage

One private [Vercel Blob](https://vercel.com/docs/vercel-blob) store:

| Path                                        | Contents                                               |
| ------------------------------------------- | ------------------------------------------------------ |
| `db/v1/<collection>.json`                   | `{ records: { [id]: record } }` for one collection     |
| `db/v1/settings.json`                       | Password hashes and versions, the announcement         |
| `audit/v1/<yyyy-mm>/<time>-<id>.json`       | One audit entry per write or login attempt             |
| `backups/v1/<yyyy-mm-dd>/<collection>.json` | The collection as it was before the day's first change |
| `photos/v1/<id>.<ext>`                      | Uploaded photos and logos                              |
| `ratelimit/v1/<hash>.json`                  | Failed login counts per hashed IP                      |

Writes are read, change, write with the document's ETag (`ifMatch`), retried on a conflict, so
two people saving at once never lose each other's change.

## Configuration

| Variable                     | What it is                                                      |
| ---------------------------- | --------------------------------------------------------------- |
| `PORTAL_PASSWORD_HASH`       | scrypt hash of the brother password (`npm run hash-password`)   |
| `PORTAL_ADMIN_PASSWORD_HASH` | scrypt hash of the admin password                               |
| `PORTAL_SESSION_SECRET`      | At least 32 random bytes, base64, used to sign sessions         |
| `BLOB_READ_WRITE_TOKEN`      | Added by Vercel when the Blob store is connected to the project |

A password changed from the admin page is stored in `settings.json` and wins over the
environment variable, so the exec board can rotate it every semester without touching Vercel.
