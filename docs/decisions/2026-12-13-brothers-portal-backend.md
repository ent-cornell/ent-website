# Brothers portal backend: Postgres, Vercel Functions and Google sign-in

> The portal moved to [ent-portal](https://github.com/ent-cornell/ent-portal) on December 24, 2026.
> This is kept as history: the paths below are the old ones.

## Context

The chapter wants a private brothers portal: a directory of members and alumni, their
ventures, the professional network, pitch competitions, resources, the lineage map and
matchmaking between brothers and contacts. The site is static and this repository is public,
so member data cannot live here.

The first plan (v1, the previous `portal-api/README.md`) kept the data as JSON documents in a
private Vercel Blob store, behind one shared password, with an edit key per profile. The owner
then asked for more: each member signs in on their own (with Google), is checked to be in ENT
through the roster or an invite link, and keeps their own profile current, while a shared main
password still opens the portal. Profiles may also be enriched from public sources for better
matches, which members then confirm. That brings accounts, invites, approvals, uniqueness rules
and references between collections, and queries such as the lineage tree.

## Options

1. **Vercel Blob JSON documents** (the v1 plan). Nothing to operate, but no constraints,
   transactions or queries: every write rewrites a whole collection under an ETag retry loop,
   and accounts, invites and unique emails would all be checked by hand.
2. **Supabase or Firebase.** Hosted database and sign-in in one. Each brings its own SDK, its own
   rules language and lock-in, and the browser would talk to a third-party origin instead of
   `www.entcornell.com`.
3. **Static JSON in this repository.** Free and simple, but the repository is public, so member
   data cannot go there.
4. **Postgres behind a small API on Vercel Functions.** Plain SQL with constraints and
   transactions, the same database locally and in production, and sign-in rules kept in our
   own code.

## Decision

Option 4.

- Postgres 18 runs in a Docker container for development and tests (`portal-api/compose.yaml`)
  and as a hosted database (Neon, also 18) in production, reached through `DATABASE_URL`. Migrations are plain
  SQL files in `portal-api/db/migrations/`.
- The API is a separate Vercel project (`portal-api/`, Vercel Functions on Node 24). The site
  forwards `/api/portal/*` to it with an external rewrite, so the session cookie stays
  first-party. In development the Vite server proxies the same path to the API on port 3001.
- Members sign in with Google. The server verifies the ID token and lets the account in when
  its email, or the NetID of its `@cornell.edu` address, is on the roster, or with an invite
  link; anyone else waits for an admin's approval. The shared brother password stays as
  read-only access: no writes and no members-only fields. An admin password remains as a
  break-glass path for setting up the first admin accounts.
- Facts from public sources come in through the admin import with their sources, and stay
  marked as unconfirmed until the member reviews or edits them.

## Consequences

- The public site stays static. The portal's data has its own project, database, tests and CI
  job (a Postgres service container); the root checks lint and format `portal-api/` too.
- A schema change needs a migration next to the `lib/schema.js` change; a test fails when the
  two disagree.
- There is a database to run: migrations before deploys (over the direct connection string, as
  a pooler can't hold their lock), backups (exports plus the provider's point-in-time restore)
  and connection limits (a pooled connection string, at most 3 connections per function
  instance).
- Google sign-in needs an OAuth client (`GOOGLE_CLIENT_ID`) that lists the site's origins;
  without it only the two passwords work.
- The v1 edit keys are gone: `claimed` now means an active account links to the person. The
  portal's pages must move to the v2 API before launch, and the site's rewrite to the API comes
  with that launch.
