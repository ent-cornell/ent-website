# Updating the content

Step by step for the most common changes. The README has the
[list of files](../README.md#update-the-content).

## Add a member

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

## Start a new recruitment season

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

## Add a student venture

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

## Images

Phone photos are 3–15 MB each and make the site crawl on mobile data. Every photo goes
through `npm run images` before it is committed.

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
  for the emblem. The tab icon is `public/favicon.svg`, the emblem on a white square so it reads on
  any tab color; `favicon.ico`, `emblem-*.png` and `apple-touch-icon.png` are the same drawing.
- Name files `FirstLast-Headshot.jpg`, without spaces. When you replace a photo, delete the
  old one.

## Troubleshooting

### `npm test` or `npm run check:content` says an image is missing

The path in the code doesn't match a file in `public/`. Check the spelling, the extension
(`.webp` after `npm run images`) and the leading `/`. The test output lists each broken
path and the file it is written in.

### CI fails on "Format"

Run `npm run format`, commit the result and push again.

### The event popup doesn't show up

It shows once per browser session, and only while a future event exists in
`recruitmentEvents.js`. On the home page it waits until the hero has scrolled away. Open the
site in a private window to see it again; if the season is over, that is expected.

### A page works on the preview but 404s when opened directly

The SPA rewrite in `vercel.json` handles that; check it is still there and that the route is
declared in `src/App.jsx`.
