# ENT website

The public website of Epsilon Nu Tau, Cornell (www.entcornell.com): a static React SPA built
with Vite and deployed by Vercel.

**It is not:** an application system. The public pages are static: their content lives in
`src/components/**/*Data.js` and `recruitmentEvents.js`, except `/studentVentures` and
`/brothers`, which show the portal's public feeds (ventures their founders chose to show, and
current members who chose to show their card, as soon as they turn it on) and fall back to
their static lists when the portal can't be reached or lists none (`/studentVentures` also
while loading; `/brothers` shows no cards while loading). Each card on `/brothers` opens that
brother's page, `/brothers/<name>`, from the same list. `/portal` is the
member portal; its data and sign-in come from the portal API, a separate project in
`portal-api/` (see its README). Who owns each hosted piece of the portal, how to move it to the
club and the yearly checklist are in that README's "Keeping it running" section.

The rules for everyone, roles and approvals included, are in `CONTRIBUTING.md`; this file adds
what an agent needs and never loosens them. Personal standards on someone's machine apply only
where the repo says nothing.

## Hard rules

1. English everywhere in the repo. We talk in Spanish.
2. `main` is production (Vercel). Never push to it: branch → PR → squash. The VP of Tech
   approves every change (`CONTRIBUTING.md`): merge only when they ask for that merge.
3. `npm run check && npm run build` pass before any PR. A content-only change (the data files
   in the README's Update the content table, `public/`, `docs/`, Markdown) can run
   `npm run check:content` instead; CI runs the full check on the PR either way.
4. README and CHANGELOG are updated in the same PR as the change. `src/readme.test.js` fails
   when a route, content file, npm script or screenshot is missing from the README; after a
   visual change, run `npm run readme:assets` and commit the new images.
5. Authorship: the person making the change. No Claude attribution anywhere.
6. This is the club's shared repo: other members edit content through GitHub. Keep data
   files simple to edit by hand.
7. Images go through `npm run images` before they are committed and are referenced with
   absolute paths (`/images/x.webp`). Tests enforce both.

## Where things are

| What                     | Where                                                                     |
| ------------------------ | ------------------------------------------------------------------------- |
| Routes and shared layout | `src/App.jsx`                                                             |
| Pages and components     | `src/components/*.jsx` (each with its `.css`)                             |
| Used by site and portal  | `src/shared/` (the site and the portal never import from each other)      |
| Content                  | `src/components/*Data.js`, `recruitmentEvents.js`, `applicationConfig.js` |
| Static files and images  | `public/`                                                                 |
| Hosting config           | `vercel.json`                                                             |
| Roles and approvals      | `CONTRIBUTING.md`, `.github/CODEOWNERS`                                   |
| Decisions                | `docs/decisions/`                                                         |

## Commands

`npm run dev` · `npm run check` · `npm run check:content` · `npm run build` · `npm test` · `npm run images`
