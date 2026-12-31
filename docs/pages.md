# How the pages work

What each page does and why, for whoever changes its code. The list of pages is in the
[README](../README.md#pages).

## Shared by every page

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

## Student ventures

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

## Brothers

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

## Venture filters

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
