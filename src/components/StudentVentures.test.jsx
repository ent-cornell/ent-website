import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";
import StudentVentures from "./StudentVentures";
import { feedVentures } from "./studentVenturesFeed";
import { MAX_SECTORS, VENTURE_SECTORS } from "./portal/ventureOptions";

// Made-up ventures and founders: the repository is public. The page reads this list in place
// of StudentVenturesData.js; the first test checks the file itself.
vi.mock("./StudentVenturesData", () => ({
  studentventures: [
    {
      title: "Ledgerly",
      desc: "Bookkeeping for campus clubs.",
      img: "/studentbusinesses/Ledgerly.webp",
      link: "ledgerly.example.com",
      founder: "Pat Example",
      sectors: ["Fintech"],
    },
    {
      title: "Tide & Table",
      desc: "Supper clubs by the lake.",
      img: "/studentbusinesses/TideTable.webp",
      founder: "Sam Sample",
      sectors: ["Hospitality", "Media"],
    },
  ],
}));

const FEED = [
  {
    id: "v_tidetable0",
    name: "Tide&Table",
    tagline: null,
    description: "Supper clubs and pop-up dinners by the lake.",
    sectors: [],
    status: "active",
    website: null,
    instagram: "https://instagram.example.com/tideandtable",
    linkedin: "https://linkedin.example.com/tide",
    logoUrl: null,
    founders: ["Sam Sample", "Riley Doe"],
    otherFounders: "Jordan Roe",
  },
  {
    id: "v_greenloop0",
    name: "Greenloop",
    tagline: "Compost pickup for dorms.",
    description: null,
    sectors: ["Climate"],
    website: "https://greenloop.example.com",
    logoUrl: "/api/portal/public/ventures/v_greenloop0/logo",
    founders: ["Alex Example"],
    otherFounders: null,
  },
];

const json = (body, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

const shown = () =>
  [...document.querySelectorAll(".venture-card .venture-caption")].map((c) => c.textContent);
const card = (title) =>
  document.querySelector(`[aria-label="Read more about ${title}"]`).parentNode;

function open(answer) {
  const fetch = vi.fn(async () => (typeof answer === "function" ? answer() : answer));
  vi.stubGlobal("fetch", fetch);
  render(
    <MemoryRouter>
      <StudentVentures />
    </MemoryRouter>,
  );
  return { fetch, user: userEvent.setup() };
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("Student Ventures data", () => {
  it("gives each venture up to three known sectors and no old category", async () => {
    const { studentventures } = await vi.importActual("./StudentVenturesData");
    const problems = studentventures.flatMap(({ title, sectors = [], ...venture }) => [
      ...("category" in venture ? [`${title}: category`] : []),
      ...(sectors.length > MAX_SECTORS ? [`${title}: more than ${MAX_SECTORS}`] : []),
      ...(new Set(sectors).size < sectors.length ? [`${title}: a sector twice`] : []),
      ...sectors.filter((s) => !VENTURE_SECTORS.includes(s)).map((s) => `${title}: ${s}`),
    ]);
    expect(problems).toEqual([]);
  });
});

describe("Student Ventures page", () => {
  it("shows the static list at once, then exactly the portal's feed in its place", async () => {
    let answer;
    const { fetch } = open(() => new Promise((resolve) => (answer = resolve)));
    expect(shown()).toEqual(["Ledgerly", "Tide & Table"]);

    await waitFor(() => expect(fetch).toHaveBeenCalledTimes(1));
    const [url, init] = fetch.mock.calls[0];
    expect(url).toBe("/api/portal/public/ventures");
    expect(init.credentials).toBe("omit");
    expect(init.headers).not.toHaveProperty("X-ENT-Portal");

    await act(async () => answer(json({ ventures: FEED })));
    // Ledgerly is not in the feed (its founders unticked it), so it leaves the page. Tide & Table
    // keeps its place from the static list, under the name the feed gives it.
    await waitFor(() => expect(shown()).toEqual(["Tide&Table", "Greenloop"]));

    // Every field comes from the feed, none from the static entry.
    const tide = card("Tide&Table");
    expect(within(tide).queryByRole("img")).not.toBeInTheDocument();
    expect(tide).toHaveTextContent("Supper clubs and pop-up dinners by the lake.");
    expect(tide).toHaveTextContent("Founded by Sam Sample & Riley Doe & Jordan Roe");
    // No website, so the link is the Instagram.
    expect(within(tide).getByRole("link", { name: "Learn more" })).toHaveAttribute(
      "href",
      "https://instagram.example.com/tideandtable",
    );

    const green = card("Greenloop");
    expect(within(green).getByRole("img")).toHaveAttribute(
      "src",
      "/api/portal/public/ventures/v_greenloop0/logo",
    );
    expect(green).toHaveTextContent("Compost pickup for dorms.");
  });

  it("puts the ventures the static list names first, in its order, then the rest", async () => {
    open(
      json({
        ventures: [
          { name: "Greenloop" },
          { name: "TIDE & TABLE" },
          { name: "Brightpath" },
          { name: "ledgerly" },
        ],
      }),
    );
    await waitFor(() =>
      expect(shown()).toEqual(["ledgerly", "TIDE & TABLE", "Greenloop", "Brightpath"]),
    );
  });

  it("filters the feed's ventures by sector", async () => {
    const { user } = open(json({ ventures: FEED }));
    await waitFor(() => expect(shown()).toEqual(["Tide&Table", "Greenloop"]));
    const filters = screen.getAllByRole("button", { pressed: false }).map((b) => b.textContent);
    // Only the feed's sectors: the static entries' Fintech, Hospitality and Media are gone.
    expect(filters).toEqual(["Climate"]);

    await user.click(screen.getByRole("button", { name: "Climate" }));
    expect(shown()).toEqual(["Greenloop"]);
    await user.click(screen.getByRole("button", { name: "All" }));
    expect(shown()).toHaveLength(2);
  });

  it("opens a venture as a modal dialog, with focus inside, and gives focus back", async () => {
    const showModal = vi.spyOn(HTMLDialogElement.prototype, "showModal");
    const { user } = open(json({ ventures: [] }));
    const opener = screen.getByRole("button", { name: "Read more about Ledgerly" });
    opener.focus();
    await user.keyboard("{Enter}");
    const dialog = await screen.findByRole("dialog", { name: "Ledgerly" });
    expect(showModal).toHaveBeenCalledTimes(1);
    expect(dialog).toHaveAttribute("open");
    expect(within(dialog).getByRole("button", { name: "Back" })).toHaveFocus();
    await user.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(opener).toHaveFocus();
    showModal.mockRestore();
  });

  it.each([
    ["a network error", () => Promise.reject(new TypeError("offline"))],
    ["an error status", () => json({ error: { code: "server_error" } }, 503)],
    ["a body that is not JSON", () => new Response("<html>", { status: 200 })],
    ["the wrong shape", () => json({ ventures: "none" })],
    ["no body", () => json(null)],
    ["an empty list", () => json({ ventures: [] })],
    ["a list with no usable venture", () => json({ ventures: [null, { name: "  " }, "Odd"] })],
  ])("keeps the static list after %s", async (_, answer) => {
    const { fetch } = open(answer);
    await waitFor(() => expect(fetch).toHaveBeenCalled());
    await act(async () => {});
    expect(shown()).toEqual(["Ledgerly", "Tide & Table"]);
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(within(card("Ledgerly")).getByRole("link", { name: "Learn more" })).toHaveAttribute(
      "href",
      "https://ledgerly.example.com",
    );
  });
});

describe("feedVentures", () => {
  const STATIC = [
    { title: "Ledgerly", desc: "Static.", img: "/a.webp", link: "https://a.example.com" },
    { title: "Café Nord", desc: "Coffee.", img: "/b.webp", sectors: ["Hospitality"] },
  ];

  it("matches names by ventureNameKey and keeps one venture per name", () => {
    const shownList = feedVentures(STATIC, [
      { name: "Brightpath", description: "Study plans." },
      { name: "cafe nord", tagline: "Coffee by the gorge." },
      { name: "BRIGHT PATH", tagline: "Plans that adapt." },
      { name: "ＬＥＤＧＥＲＬＹ" },
    ]);
    expect(shownList.map((v) => v.title)).toEqual(["ＬＥＤＧＥＲＬＹ", "cafe nord", "Brightpath"]);
    // Nothing comes from the static entry: no description, image or sectors.
    expect(shownList[1]).toEqual({
      title: "cafe nord",
      tagline: "Coffee by the gorge.",
      desc: undefined,
      img: undefined,
      link: undefined,
      founder: undefined,
      sectors: undefined,
    });
    expect(shownList[2]).toMatchObject({ desc: "Study plans.", tagline: undefined });
  });

  it("takes every field from the feed, even for a venture the static list names", () => {
    const [ledgerly] = feedVentures(
      [{ ...STATIC[0], founder: "Pat Example", tagline: "Books for clubs." }],
      [
        {
          name: "LEDGERLY",
          tagline: "Books for every club.",
          description: "Bookkeeping, now with dues.",
          website: "https://ledgerly.example.org",
          logoUrl: "/api/portal/public/ventures/v_ledgerly00/logo",
          founders: ["Pat Example", "Sam Sample"],
          sectors: ["Fintech", "B2B"],
        },
      ],
    );
    expect(ledgerly).toEqual({
      title: "LEDGERLY",
      tagline: "Books for every club.",
      desc: "Bookkeeping, now with dues.",
      img: "/api/portal/public/ventures/v_ledgerly00/logo",
      link: "https://ledgerly.example.org",
      founder: "Pat Example & Sam Sample",
      sectors: ["Fintech", "B2B"],
    });
  });

  it("drops unsafe links and images, and entries with no name", () => {
    const shownList = feedVentures(STATIC, [
      {
        name: "Ledgerly",
        website: "javascript:alert(1)",
        instagram: "data:text/html,hi",
        linkedin: "https://linkedin.example.com/ledgerly",
        logoUrl: "https://elsewhere.example.com/logo.png",
      },
      { name: "Sneaky", website: "javascript:alert(1)", logoUrl: "//elsewhere.example.com/x" },
      { name: "Private", logoUrl: "/api/portal/photos/abc" },
      { name: "Slashes", logoUrl: "/\\elsewhere.example.com/x" },
      { name: "" },
      { name: "!!!" },
      null,
      "Ledgerly",
    ]);
    expect(shownList.map((v) => v.title)).toEqual(["Ledgerly", "Sneaky", "Private", "Slashes"]);
    // The first safe link wins; the image from another site goes.
    expect(shownList[0]).toMatchObject({
      link: "https://linkedin.example.com/ledgerly",
      img: undefined,
    });
    for (const venture of shownList.slice(1)) {
      expect(venture.link).toBeUndefined();
      expect(venture.img).toBeUndefined();
    }
  });

  it.each([
    ["a tab that hides a second slash", "/\t/elsewhere.example/x.png"],
    ["a newline", "/\n/elsewhere.example/x.png"],
    ["a backslash", "/\\elsewhere.example/x.png"],
    ["dot segments into a private route", "/api/portal/public/../photos/AAAA"],
    ["encoded dot segments", "/api/portal/public/%2e%2e/photos/AAAA"],
    ["an encoded slash", "/api/portal/public/ventures/..%2fphotos"],
    ["a dot segment elsewhere", "/images/./../api/portal/photos/AAAA"],
    ["another API route", "/api/portal/photos/AAAA"],
    ["a dot segment into the API", "/./api/portal/photos/AAAA"],
    ["a file outside the image folders", "/favicon.ico"],
    ["a logo route for no venture id", "/api/portal/public/ventures/x/../../photos/AAAA/logo"],
    ["a public route that is not a logo", "/api/portal/public/ventures"],
  ])("refuses an image with %s", (_, logoUrl) => {
    const [venture] = feedVentures([], [{ name: "Odd", logoUrl }]);
    expect(venture.img).toBeUndefined();
  });

  it.each([
    "/studentbusinesses/labs.webp",
    "/ventures/logos/labs.png",
    "/images/labs.webp",
    "/api/portal/public/ventures/v_ledgerly00/logo",
  ])("keeps an image at %s", (logoUrl) => {
    const [venture] = feedVentures([], [{ name: "Fine", logoUrl }]);
    expect(venture.img).toBe(logoUrl);
  });
});
