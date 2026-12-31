<a href="https://www.entcornell.com">
  <img src="docs/readme/banner.webp" alt="Epsilon Nu Tau, Tau Chapter at Cornell University: the nation's first entrepreneurship fraternity" width="100%" />
</a>

<p align="center">
  <a href="https://www.entcornell.com"><img alt="Live site" src="https://img.shields.io/website?url=https%3A%2F%2Fwww.entcornell.com&style=for-the-badge&label=www.entcornell.com&up_message=live&up_color=6E1010&down_color=555555"></a>
  <a href="https://github.com/ent-cornell/ent-website/actions/workflows/ci.yml"><img alt="CI" src="https://img.shields.io/github/actions/workflow/status/ent-cornell/ent-website/ci.yml?branch=main&style=for-the-badge&label=CI&color=6E1010"></a>
  <img alt="Deployed on Vercel" src="https://img.shields.io/badge/Vercel-deployed-111111?style=for-the-badge&logo=vercel&logoColor=white">
</p>

<p align="center">
  <img alt="React 19" src="https://img.shields.io/badge/React-19-D62828?style=flat-square&logo=react&logoColor=white">
  <img alt="Vite 8" src="https://img.shields.io/badge/Vite-8-D62828?style=flat-square&logo=vite&logoColor=white">
  <img alt="React Router 7" src="https://img.shields.io/badge/React_Router-7-D62828?style=flat-square&logo=reactrouter&logoColor=white">
  <img alt="Node 24" src="https://img.shields.io/badge/Node-24-D62828?style=flat-square&logo=nodedotjs&logoColor=white">
  <img alt="Tested with Vitest" src="https://img.shields.io/badge/tested_with-Vitest-D62828?style=flat-square&logo=vitest&logoColor=white">
</p>

<p align="center">
  <a href="https://www.entcornell.com"><b>Live site</b></a> ·
  <a href="#-update-the-content"><b>Update the content</b></a> ·
  <a href="#-run-it-locally"><b>Run it locally</b></a> ·
  <a href="#-from-change-to-live"><b>Ship a change</b></a> ·
  <a href="CONTRIBUTING.md"><b>Contributing</b></a>
</p>

---

The official website of **Epsilon Nu Tau (ENT), Tau Chapter at Cornell University**: the
nation's first entrepreneurship fraternity and the largest student entrepreneurship
community on campus. It presents ENT to prospective members, partners and alumni: who we
are, our values, our members, the ventures they founded and the recruitment season.

> [!NOTE]
> **What this repo is not:** an application system. Applications go through a Google Form.
> The public site has no backend, database or login: every word and photo on it lives in this
> repository, which is public, except the ventures their founders choose to show on
> `/studentVentures` and the brothers who choose to show their card on `/brothers`, which come
> from the portal's public feeds. The member portal is a
> separate app, [ent-portal](https://github.com/ent-cornell/ent-portal), at portal.entcornell.com.

<table>
  <tr>
    <td width="76%"><img src="docs/readme/home.webp" alt="ENT home page on desktop" /></td>
    <td width="24%"><img src="docs/readme/home-mobile.webp" alt="ENT home page on a phone" /></td>
  </tr>
  <tr>
    <td align="center"><sub>Home, desktop</sub></td>
    <td align="center"><sub>Home, phone</sub></td>
  </tr>
</table>

## Contents

- [At a glance](#-at-a-glance)
- [How it works](#-how-it-works)
- [Pages](#-pages)
- [Run it locally](#-run-it-locally)
- [Update the content](#-update-the-content)
- [Images](#-images)
- [Quality checks](#-quality-checks)
- [From change to live](#-from-change-to-live)
- [Project structure](#-project-structure)
- [Brand](#-brand)
- [Troubleshooting](#-troubleshooting)
- [Keeping this README current](#-keeping-this-readme-current)
- [Roadmap](#-roadmap)

## ◆ At a glance

|             |                                                                                        |
| ----------- | -------------------------------------------------------------------------------------- |
| **Live**    | [www.entcornell.com](https://www.entcornell.com) (`entcornell.com` redirects to `www`) |
| **Stack**   | React 19 · React Router 7 · Vite 8 · Font Awesome                                      |
| **Hosting** | Vercel, deployed from `main` on every merge; a preview URL for every pull request      |
| **Content** | Plain JavaScript data files in `src/components/`, no CMS                               |
| **Checks**  | oxlint · Prettier · Vitest (Testing Library) · knip, on every pull request             |
| **Images**  | WebP, resized by `npm run images`; 21 MB for the whole site                            |

## ◆ How it works

The site is static: Vite turns the React code, the content files and the photos into plain
HTML, CSS and JavaScript, and Vercel serves those files worldwide. React Router switches
pages in the browser, without reloading.

```mermaid
%%{init: {"theme": "base", "themeVariables": {"primaryColor": "#6E1010", "primaryTextColor": "#ffffff", "primaryBorderColor": "#3D0808", "lineColor": "#D62828", "secondaryColor": "#F4D9D9", "tertiaryColor": "#ffffff", "fontFamily": "Georgia, serif"}}}%%
flowchart LR
    subgraph repo["This repository"]
        content["Content files<br/><code>src/components/*Data.js</code><br/><code>recruitmentEvents.js</code>"]
        pages["Pages and components<br/><code>src/components/*.jsx</code>"]
        images["Photos<br/><code>public/</code>"]
    end
    content --> pages
    pages --> build["<b>Vite build</b><br/><code>npm run build</code> → <code>dist/</code>"]
    images --> build
    build --> vercel["<b>Vercel</b><br/>CDN + SPA rewrite"]
    vercel --> site(["www.entcornell.com"])
```

## ◆ Pages

| Route              | File                                       | What it shows                                                                                                                                                              |
| ------------------ | ------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `/`                | `src/components/founders/FoundersHome.jsx` | Home: the chapter in the ENT shield, then a video of the semester (`public/videos/hero.mp4`, and `hero-phone.mp4` for phones), then a piece of each page with a link to it |
| `/about`           | `src/components/About.jsx`                 | Our story, new member education, a year at ENT and our values                                                                                                              |
| `/contact`         | `src/components/Contact.jsx`               | How to reach ENT: email, Instagram and LinkedIn                                                                                                                            |
| `/Values`          | `src/App.jsx`                              | Removed page; redirects to `/about`                                                                                                                                        |
| `/studentVentures` | `src/components/StudentVentures.jsx`       | Member ventures; search, filters in a popup, a responsive 4/3/2-column grid                                                                                                |
| `/recruitment`     | `src/components/Recruitment.jsx`           | "Not open yet" until `RECRUITMENT_OPEN`; then the timeline, rounds and form. FAQ                                                                                           |
| `/brothers`        | `src/components/Brothers.jsx`              | Executive board, members by pledge class, from the portal's feed                                                                                                           |
| `/brothers/:slug`  | `src/components/BrotherProfile.jsx`        | One brother's page, opened from their card on `/brothers`                                                                                                                  |
| `/newsletter`      | `src/App.jsx`                              | Removed page; redirects to `/`                                                                                                                                             |
| `/privacy`         | `src/components/Privacy.jsx`               | What the member portal stores and who sees it (linked from the footer)                                                                                                     |
| `/new`             | `src/App.jsx`                              | Old preview link of the redesign; redirects to `/`                                                                                                                         |
| `/newsletter/:id`  | `src/App.jsx`                              | Removed page; redirects to `/`                                                                                                                                             |
| `/portal/*`        | `src/App.jsx`                              | Sends the visitor to the member portal, portal.entcornell.com                                                                                                              |
| `*`                | `src/App.jsx`                              | Any other address: "Page not found" with the navbar, the footer and links back                                                                                             |

`/members` redirects to `/brothers`. Every page shares the navbar, the footer and the
upcoming-event popup, wired in `src/App.jsx`, and opens at its top (`ScrollToTop` there) unless
its link names a spot with `#`. The ENT logo in the navbar links to the home page (to its top when
already there) and closes the phone menu. Brothers reach the portal from the footer's "Member
portal" link. There is also a hidden way in, the portrait on the contact page (`src/components/founders/Portrait.jsx`), with
no hint on the page. Four quick taps or clicks on it, then, within six seconds, one circle traced
around his face, with the mouse (just moving) or a finger (a drag), open `/portal`. The circle
counts the angle the pointer turns around the face's center while it stays in a ring around the
face, in either direction and with some slack; straying off the ring for more than half a second,
or running out of time, starts over quietly. While it waits for the circle, a drag on the
portrait doesn't scroll the page. The privacy page names the portal without a link, and
`/recruitment` has no portrait.

`/studentVentures` shows the portal's public feed (`GET /api/portal/public/ventures`, no
session): the ventures whose founders (or an admin) ticked "Show on entcornell.com" in the
portal's venture form, which starts unticked for a new venture because the page names its
founders. Only a venture's founders or an admin can change or show it, and names are unique, so
the feed is the public list: when it answers with at least one venture, the page shows exactly
the feed's ventures, with every field from the feed (the link is the website, else the
Instagram, else the LinkedIn). A founder's edits show there, and unticking the box takes
the venture off, within a few minutes: the feed is cached for up to a minute in the browser and five
at the CDN. `src/components/studentVenturesFeed.js` keeps the page's familiar order: ventures
whose name matches an entry in `src/components/StudentVenturesData.js` (by `ventureNameKey`,
ignoring case, spaces, punctuation and accents) come in that file's order, the rest after them
in the feed's order; nothing else is taken from the file. Only http(s) links render, and only
images that are a file in the site's image folders (`isSitePhoto` in `src/shared/contract.js`:
`/images/`, `/studentbusinesses/`, `/ventures/` and the `/headshots` folders, with no `.` or
`..` segment, no `//` and nothing a browser would rewrite) or a venture's logo at
`/api/portal/public/ventures/<id>/logo`. The portal shows a person's photo or a venture's logo
by the same rule. `StudentVenturesData.js`
is the fallback: the page shows it at once while the feed loads, and keeps it, with no error,
when the portal can't be reached, answers something unexpected or lists no venture. A venture opens as a modal dialog: focus moves into
it, the page behind it is inert, and closing it gives focus back to the card.

Every venture image goes through `src/shared/VentureImage.jsx`: the cards on both ventures
pages, the `/studentVentures` dialog, the logo preview in the portal's venture form and the
Admin page's entcornell.com list. The cards' boxes are 3:2 (square on `/studentVentures` on
phones). Once the image loads, `src/shared/imageFit.js` reads it on a 64 px canvas and
decides how it fills its box. A photo (an edge of many colors) fills it, unless it is a banner
2.4:1 or wider, which shows whole on its edges' mean color. A logo fills the box only when
filling it cuts nothing off the mark and leaves it room at the box's sides; otherwise it shows
whole with even padding, as does any logo cut close to its edges. A logo on its own background
(one solid color, or a gradient or thin frame that changes smoothly along every side) sits on
that color, or on the edges' mean color. One on a transparent background sits on the cards'
beige, on near-black when the mark is too light to read on the beige, or on a mid gray when it
has both light and dark parts. An image that would be blown up past twice its size shows at
twice its size, centered. Only images on the site's own origin are read (production serves
`/api/portal` through the rewrite in `vercel.json`, so uploads are too); for any other, or when
reading fails, an image far from the box's shape shows whole on the beige. The image stays
hidden until its fit is decided, then fades in (at once with reduced motion), and shows after
2.5 seconds whatever happens. An image that fails to load shows the venture's name, as a
venture with no logo does. On touch screens the `/studentVentures` cards lay the name over the
bottom of the box, so a logo shown whole sits above it, and a card showing the name in place of
a logo drops that caption.

`/brothers` shows the portal's other public feed (`GET /api/portal/public/people`, no session,
cached the same way): current members (active, new members and those away) who turned on
"Show my profile on entcornell.com" on the portal's Profile page.
The Profile page says exactly what the card shows (name, photo, pledge class, graduation year,
majors and minors, campus involvement and hobbies, an e-board role if they hold one, and the
email only if they choose it), shows a preview of the card and of the page it opens
(`src/shared/BrotherCard.jsx` and `BrotherDetails.jsx`, the ones the site uses), a choice to show their email and a Contact button, a slider for where the
photo is cropped (`photoFocus`, 0 for its top to 100 for its bottom) and the card's status: on
the site, turned on but not shown while the profile is hidden or the member is alumni, or off.
Turning it on, every change to the card and turning it off show on the page within a few
minutes. While the card is on the site with no campus involvement or no hobbies, the Profile page
asks for them with Edit profile, since a card without them looks empty. Admins look at new and
changed cards afterwards, on the Admin page (entcornell.com, above). Admins set the e-board role
and its order, the card's note (such as "Currently Away") and its place in the
pledge class from the person's dialog in the portal (`AdminSiteRole.jsx`).
For now the site decides the board itself: `eboard` in `BrothersData.js` gives who is on it, their
role and the order, and a class entry with `hidden: true` keeps that person off the page
(`withSiteBoard` in `src/components/brothersPage.js`). One with
`show: true` puts someone who agreed to it on the page while the portal doesn't list them, and `sitePhoto: true` shows the photo in
`BrothersData.js` instead of the portal's. The rest of each card is the feed's, and
someone whose card is off stays off the board. The portal's e-board roles show only while the feed
lists nobody from that board. The board goes back to the portal's roles with the portal's redesign.
Statuses change on their own as semesters end: when a pledge class's semester ends (Fall on
January 1, Spring on June 1, Summer on September 1), its new members become active brothers, and
on June 1 of their graduation year current members become alumni and leave the page. The
portal API applies this on the first request of each day; admins keep each class's semester in
the Admin page's Pledge classes section (`AdminClasses.jsx`). The details are in
[ent-portal's server README](https://github.com/ent-cornell/ent-portal/blob/main/server/README.md),
"Semester update".
`src/components/brothersFeed.js`, loaded only with the page, lays the feed out as
`BrothersData.js` does: the Executive Board first, then every pledge class, newest first (`classIndex`), people in a class by their class order
(`siteOrder`) and then by name, and people with no class last under "More brothers". A class is
one heading however the portal spells it ("Kappa", "kappa class"), its Greek letters written the
usual way (`classTitle`). The page is
a grid of square photos (`BrotherCard.jsx`), four a row on a wide screen, three on a narrower one
and two on a phone, each with the name and one line under it: the e-board role on the Executive
Board, elsewhere the major and graduation year ("Information Science '30"), and the card's note
(`siteNote`) under that. A photo comes only from the site's image folders or
`/api/portal/public/people/<id>/photo`, and a card with none shows the club's emblem. When a photo
doesn't load, such as an upload the portal no longer has, the card and the brother's page show
their headshot from `BrothersData.js` with its own crop, or the emblem when that list has none
(`onPhotoError` in `src/components/brothersPage.js`). Each card
opens the brother's own page, `/brothers/<name>` (`BrotherProfile.jsx`, `BrotherDetails.jsx`):
the name in lowercase letters and digits joined by hyphens (`brotherSlug` in
`src/components/brothersPage.js`, so "Abe Zinn-Lippard" is `/brothers/abe-zinn-lippard`), `-2`
and on for a second brother of the same name. It shows the photo, the e-board role and note,
the pledge class and graduation year, majors and minors, involvements, hobbies, and the email
with a Contact button only when the member shows it. It reads the same list as the grid, so a
member who takes their card off the site loses their page too ("Brother not found"). Back from a
brother's page, or its "All brothers" link after a click on a card, returns to the same spot on
`/brothers`, with focus back on the card that was opened, and a new visit to `/brothers` opens
at the top. `BrothersData.js` is the fallback, shown when the portal can't be reached within 8
seconds, answers something unexpected or lists nobody. On the first visit after a load the
page shows no cards while the feed loads, so a member who turned their card off never shows from the
static list on the way. A later visit, until the tab reloads, shows the feed's last list at once
while it reads the feed again; the static list is never kept that way.

Both ventures pages, `/studentVentures` and the portal's own Ventures page, filter the same way
(`src/shared/VentureFilters.jsx`). A search box and a Filters button, which shows how many
filters are on, sit above the list; the filters that are on show under them as small chips, each
with an × that removes it. The button opens a popup: a panel under it on wide screens, a sheet
from the bottom on phones (600 px and narrower), and it follows that width while open, so turning
a phone switches between the two. Focus moves into it and back to the button when
it closes, with Escape, a click outside, × or "Show N ventures"; the filters apply as they change
and "Show N ventures" counts what is left. On wide screens the panel fits the room under the
button, with at least 420 px (or all the height under the navbar in a shorter window), and the
page scrolls to show it when there is too little, keeping its heading clear of the sticky navbar.
On phones the sheet is modal (`aria-modal`, the rest of the page `inert`), the page behind it
holds still, and a tap on the dimmed page closes the sheet without reaching the link under
it. Removing a chip gives focus to the next chip, or to the Filters button after the last one.
Each choice reads the filters as the last change left them, so two quick clicks both count, and
the search box keeps what is typed in its own state and writes the address after, so no key is
lost to typing fast. A program written into the address by hand is trimmed and cut to 60
characters, an empty one is dropped, and a long chip wraps. It offers sectors (several at once), status (active,
acquired, closed), program (eLab, Pre-eLab and the other tags the ventures carry), hiring and a
sort, with Clear all, which keeps the search. On `/studentVentures` the search reads names, one-liners and founders, the
popup offers only the sectors, statuses, programs and hiring the shown ventures carry (so the
static fallback gets sectors and sort), and the sorts are the page's usual order, most recent by
founded year, and A to Z. The feed comes A to Z, so with it the usual order and A to Z match,
and most recent moves only the ventures with a founded year (the static list has none). The
portal offers every sector and status and sorts by most recent,
recently added or A to Z. Both keep the choices in the address (`?q=`, `?sector=`, `?program=`,
`?status=`, `?hiring=1`, `?sort=`, read and written by `src/shared/ventureSearch.js`
through `src/shared/useVentureFilters.js`), so a filtered list can be shared as a link. A sector
or status that no venture can have, as in a mistyped address, is left out.

<table>
  <tr>
    <td><img src="docs/readme/recruitment.webp" alt="Recruitment page" /></td>
    <td><img src="docs/readme/brothers.webp" alt="Brothers page" /></td>
    <td><img src="docs/readme/ventures.webp" alt="Student Ventures page" /></td>
  </tr>
  <tr>
    <td align="center"><sub>Recruitment</sub></td>
    <td align="center"><sub>Brothers</sub></td>
    <td align="center"><sub>Student Ventures</sub></td>
  </tr>
</table>

## ◆ Run it locally

You need [Node.js](https://nodejs.org) 24, pinned in `.nvmrc` (with
[nvm](https://github.com/nvm-sh/nvm), run `nvm use`).

```sh
git clone https://github.com/ent-cornell/ent-website.git
cd ent-website
npm ci                  # install the exact versions from package-lock.json
npm run hooks:install   # once per clone: enables the commit guard
npm run dev             # http://localhost:3000, reloads on save
```

| Command                 | What it does                                                                   |
| ----------------------- | ------------------------------------------------------------------------------ |
| `npm run dev`           | Development server with hot reload on port 3000                                |
| `npm run build`         | Production build into `dist/`                                                  |
| `npm run preview`       | Serves the production build locally                                            |
| `npm test`              | Runs the tests once (`npm run test:watch` re-runs them on save)                |
| `npm run check`         | Everything CI checks: lint, format, tests and dead code                        |
| `npm run check:content` | The quick check for a content-only change ([Quality checks](#-quality-checks)) |
| `npm run lint`          | oxlint; warnings fail too                                                      |
| `npm run format`        | Formats every file with Prettier (`npm run format:check` only checks)          |
| `npm run deadcode`      | knip: unused files, exports and dependencies                                   |
| `npm run images`        | Resizes photos and converts them to WebP ([Images](#-images))                  |
| `npm run readme:assets` | Regenerates the banner and screenshots in this README                          |
| `npm run hooks:install` | Enables the commit guard (blocks `.env` files, build output, AI attribution)   |

## ◆ Update the content

Almost every update is a change to **one data file**. You never need to touch page layout
to add a member, an event or a venture. Before you push, `npm run check:content` checks a
content-only change without running the whole test suite.

```mermaid
%%{init: {"theme": "base", "themeVariables": {"primaryColor": "#6E1010", "primaryTextColor": "#ffffff", "primaryBorderColor": "#3D0808", "lineColor": "#D62828", "fontFamily": "Georgia, serif"}}}%%
flowchart LR
    brothers["BrothersData.js (fallback)"] --> p1(["/brothers"])
    events["recruitmentEvents.js"] --> p2(["/recruitment"])
    events --> popup(["Event popup, every page"])
    config["applicationConfig.js"] --> apply(["Every Apply Here button"])
    ventures["StudentVenturesData.js"] --> p3(["/studentVentures"])
    ventures --> p4
```

| To change…                    | Edit                                    | Notes                                                                                         |
| ----------------------------- | --------------------------------------- | --------------------------------------------------------------------------------------------- |
| Members and e-board           | `src/components/BrothersData.js`        | `eboard` is the board the page shows; `brotherhood`, by pledge class, is the fallback         |
| Recruitment events and rounds | `src/components/recruitmentEvents.js`   | `recruitmentEvents`, `applicationRounds` and `RECRUITMENT_YEAR`; also feeds the event popup   |
| Application form link         | `src/components/applicationConfig.js`   | Used by every "Apply Here" button, including Round One                                        |
| Student ventures              | `src/components/StudentVenturesData.js` | The Ventures page's order and fallback (the portal's feed wins)                               |
| Home page                     | `src/components/founders/homeData.js`   | The ventures it features and the moving photos; its figures are in `src/components/Facts.jsx` |

<details>
<summary><b>Add a member</b></summary>

Once the portal's feed lists anyone, `/brothers` shows the feed: a member adds their own card
from the portal's Profile page ("Show my profile on entcornell.com"), and it shows within a few
minutes. The Executive Board is `eboard` in `BrothersData.js`. The steps below
change the fallback list, which shows when the portal can't be reached in time or lists
nobody. Someone's headshot there also shows when the photo they uploaded to the portal doesn't
load.

1. Put their headshot in `public/headshots-fall2026/` and shrink it:

   ```sh
   npm run images -- public/headshots-fall2026/FirstLast-Headshot.jpg
   ```

2. Add an entry to the right pledge class in `src/components/BrothersData.js`:

   ```js
   {
     name: "First Last",
     email: "netid@cornell.edu",
     year: "2029",
     major: "Computer Science",
     involvement: "Clubs, teams",
     hobbies: "Hobbies",
     image: "/headshots-fall2026/FirstLast-Headshot.webp",
     style: { objectPosition: "center 30%" }, // optional: moves the square crop up or down
   },
   ```

   E-board entries also take a `role`, for example `"VP Recruitment"`, and a `linkedin`, the address of
   their profile.

3. Run `npm run dev` and check the card on `/brothers` and the page it opens.
   `npm run check:content` fails if the image path doesn't match a file in `public/`.

To take someone off the page without deleting their details, add `hidden: true` to their
entry, which also hides the card the portal's feed has for them. E-board members are also in their pledge class, so hide both. The portal's directory,
alumni included, comes from the portal API, not from this file.

</details>

<details>
<summary><b>Start a new recruitment season</b></summary>

1. In `src/components/recruitmentEvents.js`, set `RECRUITMENT_YEAR` and replace
   `recruitmentEvents` and `applicationRounds`. Write dates like `"Sep 9"`; a test checks
   that every date can be read.
2. Update the application link in `src/components/applicationConfig.js`.
3. Set `NEXT_RECRUITMENT_SEASON` in `recruitmentEvents.js`: the season the home and recruitment
   pages name.
4. Set `RECRUITMENT_OPEN` to `true` there. Until then `/recruitment` says that applications
   aren't open yet. Set it back to `false` when the season ends.

The popup on every page shows the **next event that hasn't happened yet**, once per visit,
after 10 seconds or about a third of the way down the page. On the home page it waits until
the pinned hero has scrolled away, so it never covers the hero's links. Escape closes it. When
every event is in the past it stays hidden, so an old season never advertises itself.

</details>

<details>
<summary><b>Add a student venture</b></summary>

The Ventures page lists what the portal's feed lists: a founder adds the venture in the portal
and ticks "Show on entcornell.com", and it shows within a few minutes, with no change here.
`StudentVenturesData.js` sets the Ventures page's order, and is the list that page shows when the portal can't be
reached. To add a venture to it:

1. Add its logo or photo to `public/studentbusinesses/` and run `npm run images` on it.
2. Add an entry to `src/components/StudentVenturesData.js`:

   ```js
   {
     title: "Venture Name",
     desc: "One or two sentences on what it does.",
     img: "/studentbusinesses/VentureName.webp",
     link: "https://venture.com",
     founder: "First Last",
     sectors: ["Consumer apps", "AI"], // up to three, most important first
   },
   ```

   `sectors` come from `VENTURE_SECTORS` in `src/shared/contract.js`. A sector no venture has
   is left out of the page's filters. While the feed answers, the Ventures page shows the portal's version
   of the venture, or leaves it off when its founders unticked it; an entry here then only sets
   its place in the order.

</details>

## ◆ Images

Phone photos are 3–15 MB each and make the site crawl on mobile data. Every photo goes
through `npm run images` before it is committed.

```mermaid
%%{init: {"theme": "base", "themeVariables": {"primaryColor": "#6E1010", "primaryTextColor": "#ffffff", "primaryBorderColor": "#3D0808", "lineColor": "#D62828", "fontFamily": "Georgia, serif"}}}%%
flowchart LR
    photo["Phone photo<br/>JPG / PNG, 3–15 MB"] --> script["<b>npm run images</b><br/>rotate · resize · WebP"]
    script --> webp["WebP<br/>50–300 KB"]
    script --> refs["References in the code<br/>updated to .webp"]
    webp --> test{"Tests"}
    refs --> test
    test -->|"every path exists,<br/>absolute, under 1 MB"| ok(["Ready to commit"])
```

| Folder                                                            | Contents                                    | Resized to   |
| ----------------------------------------------------------------- | ------------------------------------------- | ------------ |
| `public/images/`                                                  | Page heroes, backgrounds and gallery photos | 2000 px wide |
| `public/headshots-fall2026/`, `headshots-fall2025/`, `headshots/` | Member headshots by season                  | 800 px       |
| `public/group-pics/`                                              | Group photos                                | 2000 px      |
| `public/studentbusinesses/`                                       | Student venture logos and photos            | 1200 px      |
| `public/endeavors/`                                               | Home page endeavor images                   | 1200 px      |

- Everything in `public/` is served as-is: `public/images/home1.webp` is
  `/images/home1.webp`. **Always write paths with a leading `/`**; without it an image
  breaks on nested pages like `/brothers/<name>`.
- The script keeps the phone's rotation, deletes the original (git history keeps it) and
  updates every reference in the code.
- The brand assets are `public/logo_new.svg` for the wordmark and `public/emblem.svg`
  for the emblem. The tab icon is `public/favicon.svg`, the emblem in white on red so it reads on
  any tab color; `favicon.ico`, `emblem-*.png` and `apple-touch-icon.png` are the same drawing.
- Name files `FirstLast-Headshot.jpg`, without spaces. When you replace a photo, delete the
  old one.

## ◆ Quality checks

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
- **This README** lists every route, content file, npm script and screenshot
  ([below](#-keeping-this-readme-current)).

For a change that only touches content (the data files in the table under
[Update the content](#-update-the-content), `public/`, `docs/` or Markdown),
`npm run check:content` is enough before you push. It runs the same steps as the full check,
but checks the formatting of the files you changed only and runs only their tests: the ones
that import a changed content file, plus the image and README checks. A change
that touches anything else, or deletes a content file, stops with the list of files that need
the full check, and CI still runs everything on the pull request.

Locally, `git commit` runs the commit guard (`.githooks/`, `scripts/git-guard.mjs`), which
blocks `.env` files, build output and AI attribution trailers.

## ◆ From change to live

```mermaid
%%{init: {"theme": "base", "themeVariables": {"primaryColor": "#6E1010", "primaryTextColor": "#ffffff", "primaryBorderColor": "#3D0808", "lineColor": "#D62828", "fontFamily": "Georgia, serif"}}}%%
flowchart LR
    branch["Branch from main<br/><code>feat/fall-2026-members</code>"] --> pr["Pull request"]
    pr --> ci["CI<br/>lint · format · tests · build"]
    pr --> preview["Vercel preview URL"]
    ci --> review{"Green CI<br/>+ preview looks right?"}
    preview --> review
    review -->|squash merge| main["main"]
    main -->|"~2 minutes"| live(["www.entcornell.com"])
```

1. Create a branch from `main`: `git switch -c feat/fall-2026-members`.
2. Make the change and look at it with `npm run dev`.
3. Run `npm run check` and `npm run build`. For a content-only change, `npm run check:content`
   is enough ([Quality checks](#-quality-checks)); CI runs everything on the pull request.
4. Push and open a pull request. Wait for CI, open the **Vercel preview** linked on the PR,
   and check the pages you changed.
5. Wait for the VP of Tech's approval: every change needs it
   ([who approves](CONTRIBUTING.md#who-approves)).
6. **Squash merge**, by the VP of Tech. `main` is production: the merge publishes the site.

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
[CONTRIBUTING.md](CONTRIBUTING.md).

## ◆ Project structure

```
ent-website/
├── index.html              The home page's title, description, link preview and Google's site name
├── public/                 Static files served as-is: favicon, logos, photos
├── src/
│   ├── index.jsx           Entry point, mounts <App />
│   ├── App.jsx             Routes and the shared layout (navbar, footer, event popup)
│   ├── index.css           Global styles
│   ├── components/         One .jsx per page or component, each with its own .css;
│   │                       the *Data.js content files; their *.test.* files
│   ├── shared/             Cards and filters that ent-portal has too: change both
│   ├── portalAddress.js    Where an old /portal link lives now
│   ├── content.test.js     Image paths and sizes
│   ├── readme.test.js      This README stays in sync with the code
│   ├── hosting.test.js     vercel.json: the API rewrite, the SPA fallback and headers
│   └── test/setup.js       Test setup (Vitest + Testing Library)
├── scripts/
│   ├── optimize-images.mjs npm run images
│   ├── readme-assets.mjs   npm run readme:assets
│   ├── check-content.mjs   npm run check:content
│   └── git-guard.mjs       The commit guard behind .githooks/
├── docs/
│   ├── decisions/          Why the project is set up the way it is
│   └── readme/             Banner (banner.html is its source) and screenshots
├── .github/                CI workflow, code owners, PR and issue templates, Copilot instructions
├── vite.config.js          Build, dev server and test config
└── vercel.json             Hosting config
```

## ◆ Brand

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

## ◆ Troubleshooting

<details>
<summary><b><code>npm test</code> or <code>npm run check:content</code> says an image is missing</b></summary>

The path in the code doesn't match a file in `public/`. Check the spelling, the extension
(`.webp` after `npm run images`) and the leading `/`. The test output lists each broken
path and the file it is written in.

</details>

<details>
<summary><b>CI fails on "Format"</b></summary>

Run `npm run format`, commit the result and push again.

</details>

<details>
<summary><b>The event popup doesn't show up</b></summary>

It shows once per browser session, and only while a future event exists in
`recruitmentEvents.js`. On the home page it waits until the hero has scrolled away. Open the
site in a private window to see it again; if the season is over, that is expected.

</details>

<details>
<summary><b>A page works on the preview but 404s when opened directly</b></summary>

The SPA rewrite in `vercel.json` handles that; check it is still there and that the route is
declared in `src/App.jsx`.

</details>

## ◆ Keeping this README current

The README is part of the code: **a pull request that changes how the site works updates the
README in the same PR**.

- `src/readme.test.js` fails CI when a route, content file, npm script or screenshot exists in
  the code but not here (or a screenshot linked here no longer exists).
- After a visual change, run `npm run readme:assets` to regenerate the banner and screenshots
  in `docs/readme/`, and commit them.
- The PR template asks for it, and `CHANGELOG.md` records every notable change.

## ◆ Roadmap

- [x] Move off Create React App to Vite, with lint, tests and CI on every pull request.
- [x] Make the recruitment dropdowns, venture cards and About menu keyboard-accessible.
- [x] Compress every image (358 MB → 21 MB) and use absolute image paths.
- [ ] Convert the code to TypeScript.
- [ ] Give each page its own `<title>`, description and link-preview image.
- [ ] Redesign: a stronger visual identity for ENT, with motion.

---

<p align="center">
  <img src="public/logo_new.svg" alt="ENT at Cornell" width="150" /><br />
  <sub>© Epsilon Nu Tau, Tau Chapter at Cornell University. All rights reserved.</sub><br />
  <sub><a href="https://www.instagram.com/entcornell">Instagram</a> · <a href="https://www.linkedin.com/company/epsilon-nu-tau">LinkedIn</a> · <a href="mailto:ent.cornell@gmail.com">ent.cornell@gmail.com</a></sub>
</p>
