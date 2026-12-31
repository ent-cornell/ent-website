// The title and description of each page: the browser tab, the search result and the preview of a
// shared link. The home page's are in index.html. `npm run build` writes a copy of index.html with
// these for each page (scripts/page-html.mjs), and vercel.json serves it at that address, since
// link previews don't run the site's code. A new page goes in both.
const SITE_NAME = "ENT at Cornell";

export const PAGE_META = {
  "/about": {
    title: "About",
    description:
      "Epsilon Nu Tau began in 2008 as the nation’s first entrepreneurship fraternity. Our chapter started at Cornell in 2020. See what we do in a year and what we value.",
  },
  "/brothers": {
    title: "Brothers",
    description:
      "Meet the executive board and the current members of Epsilon Nu Tau at Cornell, by pledge class.",
  },
  "/contact": {
    title: "Contact",
    description:
      "For clubs, companies, speakers and alumni who want to do something with Epsilon Nu Tau at Cornell.",
  },
  "/privacy": {
    title: "Privacy",
    description:
      "What the member portal of Epsilon Nu Tau at Cornell keeps about you, who sees it and how to change it.",
  },
  "/recruitment": {
    title: "Recruitment",
    description:
      "How to join Epsilon Nu Tau at Cornell: who can apply, when applications open and what new member education is.",
  },
  "/studentVentures": {
    title: "Student ventures",
    description:
      "Companies started by members of Epsilon Nu Tau at Cornell, from running apparel to AI tools, and the founders behind them.",
  },
};

/** What the tab says: "About | ENT at Cornell", or the site's name alone. */
export const tabTitle = (title) => (title ? `${title} | ${SITE_NAME}` : SITE_NAME);
