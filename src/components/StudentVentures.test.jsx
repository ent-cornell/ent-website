import { readFileSync } from "node:fs";
import { join } from "node:path";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, useLocation, useNavigate } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";
import StudentVentures from "./StudentVentures";
import { feedVentures } from "./studentVenturesFeed";
import { MAX_SECTORS, VENTURE_SECTORS } from "../shared/contract";
import { loadImage, mockCanvas, paintPixels, wordmark } from "../test/images";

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

// The feed with what the filters read: status, founded year, programs and hiring.
const RICH_FEED = [
  { ...FEED[0], foundedYear: null, programs: ["eLab"], hiring: true },
  { ...FEED[1], status: "active", foundedYear: 2024, programs: ["pre-elab"] },
  {
    id: "v_brightpth0",
    name: "Brightpath",
    tagline: "Study plans that adapt.",
    sectors: ["AI", "Education"],
    status: "acquired",
    foundedYear: 2025,
    programs: ["eLab"],
    hiring: true,
    founders: ["Pat Example"],
  },
];

const json = (body, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

const shown = () =>
  [...document.querySelectorAll(".venture-card .venture-caption")].map((c) => c.textContent);
const card = (title) =>
  document.querySelector(`[aria-label="Read more about ${title}"]`).parentNode;

// The page's address, as the filters left it.
function Address() {
  return <output data-testid="address">{useLocation().search}</output>;
}
const address = () => screen.getByTestId("address").textContent;
// A link to the page with another search, as a shared link or Back would bring.
function SharedLink() {
  const navigate = useNavigate();
  return (
    <button type="button" onClick={() => navigate("/studentVentures?q=brigh")}>
      Open a shared link
    </button>
  );
}

function open(answer, path = "/studentVentures") {
  const fetch = vi.fn(async () => (typeof answer === "function" ? answer() : answer));
  vi.stubGlobal("fetch", fetch);
  render(
    <MemoryRouter initialEntries={[path]}>
      <StudentVentures />
      <Address />
      <SharedLink />
    </MemoryRouter>,
  );
  return { fetch, user: userEvent.setup() };
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

// A phone query that can change while the popup is open, as when a phone turns. Returns what
// turns it, which also says how many listeners it has.
function phoneQuery(matches) {
  const listeners = new Set();
  const media = {
    matches,
    addEventListener: (type, listener) => listeners.add(listener),
    removeEventListener: (type, listener) => listeners.delete(listener),
  };
  vi.stubGlobal("matchMedia", (query) =>
    query === "(max-width: 600px)" ? media : { matches: false },
  );
  const turn = (next) => {
    media.matches = next;
    act(() => listeners.forEach((listener) => listener({ matches: next })));
  };
  turn.listening = () => listeners.size;
  return turn;
}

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

  it("opens its filters in a popup, with focus inside, and closes on Escape", async () => {
    const { user } = open(json({ ventures: FEED }));
    await waitFor(() => expect(shown()).toEqual(["Tide&Table", "Greenloop"]));
    // No row of sector buttons on the page: a search box and one Filters button.
    expect(screen.getByRole("searchbox", { name: "Search ventures" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Climate" })).not.toBeInTheDocument();
    const toggle = screen.getByRole("button", { name: "Filters" });
    expect(toggle).toHaveAttribute("aria-expanded", "false");

    await user.click(toggle);
    const popup = screen.getByRole("dialog", { name: "Filters" });
    expect(toggle).toHaveAttribute("aria-expanded", "true");
    expect(popup).toHaveFocus();
    // Only what the feed's ventures carry: the static entries' Fintech and Hospitality are gone.
    expect(
      within(within(popup).getByRole("group", { name: "Sectors" }))
        .getAllByRole("button")
        .map((b) => b.textContent),
    ).toEqual(["Climate"]);
    expect(
      within(within(popup).getByRole("group", { name: "Status" }))
        .getAllByRole("button")
        .map((b) => b.textContent),
    ).toEqual(["Active"]);
    expect(within(popup).queryByRole("group", { name: "Program" })).not.toBeInTheDocument();
    expect(within(popup).queryByRole("group", { name: "Hiring" })).not.toBeInTheDocument();

    await user.keyboard("{Escape}");
    expect(screen.queryByRole("dialog", { name: "Filters" })).not.toBeInTheDocument();
    expect(toggle).toHaveFocus();

    await user.click(toggle);
    await user.click(screen.getByRole("button", { name: "Close filters" }));
    expect(screen.queryByRole("dialog", { name: "Filters" })).not.toBeInTheDocument();
    expect(toggle).toHaveFocus();

    // A click outside closes it, and so does the button that opened it.
    await user.click(toggle);
    await user.click(screen.getByRole("heading", { level: 1 }));
    expect(screen.queryByRole("dialog", { name: "Filters" })).not.toBeInTheDocument();
    await user.click(toggle);
    await user.click(toggle);
    expect(screen.queryByRole("dialog", { name: "Filters" })).not.toBeInTheDocument();
  });

  it("filters by sector, status, program and hiring, and keeps them in the address", async () => {
    const { user } = open(json({ ventures: RICH_FEED }));
    await waitFor(() => expect(shown()).toEqual(["Tide&Table", "Greenloop", "Brightpath"]));
    await user.click(screen.getByRole("button", { name: "Filters" }));
    const popup = screen.getByRole("dialog", { name: "Filters" });
    const group = (name) => within(popup).getByRole("group", { name });
    const pick = (name, choice) =>
      user.click(within(group(name)).getByRole("button", { name: choice }));

    // Several sectors at once: a venture shows under any of them.
    await pick("Sectors", "Climate");
    expect(shown()).toEqual(["Greenloop"]);
    await pick("Sectors", "AI");
    expect(shown()).toEqual(["Greenloop", "Brightpath"]);
    expect(address()).toBe("?sector=Climate&sector=AI");
    expect(within(popup).getByRole("button", { name: "Show 2 ventures" })).toBeInTheDocument();

    await pick("Status", "Acquired");
    expect(shown()).toEqual(["Brightpath"]);
    expect(within(popup).getByRole("button", { name: "Show 1 venture" })).toBeInTheDocument();
    await pick("Status", "Acquired");
    expect(shown()).toEqual(["Greenloop", "Brightpath"]);

    // Programs are the tags the ventures carry, eLab first.
    expect(
      within(group("Program"))
        .getAllByRole("button")
        .map((b) => b.textContent),
    ).toEqual(["eLab", "Pre-eLab"]);
    await pick("Program", "Pre-eLab");
    expect(shown()).toEqual(["Greenloop"]);
    await pick("Hiring", "Hiring now");
    expect(shown()).toEqual([]);
    expect(screen.getByText("No venture matches these filters.")).toBeInTheDocument();
    expect(address()).toBe("?sector=Climate&sector=AI&program=Pre-eLab&hiring=1");
    expect(screen.getByRole("button", { name: "Filters, 4 on" })).toBeInTheDocument();

    await user.click(within(popup).getByRole("button", { name: "Clear all" }));
    expect(address()).toBe("");
    expect(shown()).toEqual(["Tide&Table", "Greenloop", "Brightpath"]);
    expect(within(popup).getByRole("button", { name: "Clear all" })).toHaveAttribute(
      "aria-disabled",
      "true",
    );
    await pick("Hiring", "Hiring now");
    expect(shown()).toEqual(["Tide&Table", "Brightpath"]);

    await user.click(within(popup).getByRole("button", { name: "Show 2 ventures" }));
    expect(screen.queryByRole("dialog", { name: "Filters" })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Filters, 1 on" })).toHaveFocus();
  });

  it("sorts in the page's order, then by founded year, then A to Z", async () => {
    const { user } = open(json({ ventures: RICH_FEED }));
    await waitFor(() => expect(shown()).toEqual(["Tide&Table", "Greenloop", "Brightpath"]));
    await user.click(screen.getByRole("button", { name: "Filters" }));
    const sorts = within(screen.getByRole("group", { name: "Sort by" }));
    expect(sorts.getAllByRole("button").map((b) => b.textContent)).toEqual([
      "Featured",
      "Most recent",
      "A to Z",
    ]);
    expect(sorts.getByRole("button", { name: "Featured" })).toHaveAttribute("aria-pressed", "true");

    // Tide&Table has no year, so it comes last.
    await user.click(sorts.getByRole("button", { name: "Most recent" }));
    expect(shown()).toEqual(["Brightpath", "Greenloop", "Tide&Table"]);
    expect(address()).toBe("?sort=recent");
    await user.click(sorts.getByRole("button", { name: "A to Z" }));
    expect(shown()).toEqual(["Brightpath", "Greenloop", "Tide&Table"]);
    expect(address()).toBe("?sort=name");
    await user.click(sorts.getByRole("button", { name: "Featured" }));
    expect(shown()).toEqual(["Tide&Table", "Greenloop", "Brightpath"]);
    expect(address()).toBe("");
  });

  it("reads its filters from a shared address and removes them chip by chip", async () => {
    const { user } = open(
      json({ ventures: RICH_FEED }),
      "/studentVentures?sector=AI&hiring=1&sort=name&q=brigh",
    );
    await waitFor(() => expect(shown()).toEqual(["Brightpath"]));
    expect(screen.getByRole("searchbox", { name: "Search ventures" })).toHaveValue("brigh");
    expect(screen.getByRole("button", { name: "Filters, 2 on" })).toBeInTheDocument();
    const chips = screen.getByRole("list", { name: "Filters on" });
    expect(
      within(chips)
        .getAllByRole("button")
        .map((b) => b.getAttribute("aria-label") ?? b.textContent),
    ).toEqual(["Remove AI", "Remove Hiring now", "Remove Sort: A to Z", "Clear all"]);

    await user.click(within(chips).getByRole("button", { name: "Remove Hiring now" }));
    expect(address()).toBe("?q=brigh&sector=AI&sort=name");
    await user.clear(screen.getByRole("searchbox", { name: "Search ventures" }));
    expect(address()).toBe("?sector=AI&sort=name");
    await user.click(screen.getByRole("button", { name: "Remove AI" }));
    expect(shown()).toEqual(["Brightpath", "Greenloop", "Tide&Table"]);
    await user.click(screen.getByRole("button", { name: "Remove Sort: A to Z" }));
    expect(address()).toBe("");
    expect(screen.queryByRole("list", { name: "Filters on" })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Filters" })).toBeInTheDocument();
  });

  it("closes the phone sheet on its backdrop's click, not before, and holds the page still", async () => {
    vi.stubGlobal("matchMedia", (query) => ({ matches: query === "(max-width: 600px)" }));
    const { user } = open(json({ ventures: FEED }));
    await waitFor(() => expect(shown()).toHaveLength(2));
    const toggle = screen.getByRole("button", { name: "Filters" });
    await user.click(toggle);
    expect(document.documentElement.style.overflow).toBe("hidden");
    const backdrop = document.querySelector(".filter-popover-backdrop");
    // Gone on pointerdown, the backdrop would let the click through to the link under it.
    fireEvent.pointerDown(backdrop);
    expect(screen.getByRole("dialog", { name: "Filters" })).toBeInTheDocument();
    fireEvent.click(backdrop);
    expect(screen.queryByRole("dialog", { name: "Filters" })).not.toBeInTheDocument();
    expect(toggle).toHaveFocus();
    expect(document.documentElement.style.overflow).toBe("");
  });

  it("fits the panel to the room under the button on wide screens", async () => {
    const box = { top: 300, bottom: 920, left: 0, right: 460, width: 460, height: 620 };
    vi.spyOn(HTMLDialogElement.prototype, "getBoundingClientRect").mockReturnValue(box);
    const scrolled = vi.spyOn(Element.prototype, "scrollIntoView");
    const { user } = open(json({ ventures: FEED }));
    await waitFor(() => expect(shown()).toHaveLength(2));
    await user.click(screen.getByRole("button", { name: "Filters" }));
    const popup = screen.getByRole("dialog", { name: "Filters" });
    expect(popup.style.getPropertyValue("--filter-fit")).toBe(`${window.innerHeight - 316}px`);
    expect(scrolled).toHaveBeenCalledWith({ block: "nearest" });
    expect(document.documentElement.style.overflow).toBe("");
    vi.restoreAllMocks();
  });

  it("gives the panel room near the bottom of the window, and scrolls the page to show it", async () => {
    const box = { top: 560, bottom: 980, left: 0, right: 460, width: 460, height: 420 };
    vi.spyOn(HTMLDialogElement.prototype, "getBoundingClientRect").mockReturnValue(box);
    const scrolled = vi.spyOn(Element.prototype, "scrollIntoView");
    const { user } = open(json({ ventures: FEED }));
    await waitFor(() => expect(shown()).toHaveLength(2));
    await user.click(screen.getByRole("button", { name: "Filters" }));
    // Under 200 px left under the button: the panel takes 420 and the page scrolls to it.
    const popup = screen.getByRole("dialog", { name: "Filters" });
    expect(popup.style.getPropertyValue("--filter-fit")).toBe("420px");
    expect(scrolled).toHaveBeenCalledWith({ block: "nearest" });
    vi.restoreAllMocks();
  });

  it("keeps the panel's heading clear of the navbar in a short window", async () => {
    vi.stubGlobal("innerHeight", 400);
    const navbar = document.body.appendChild(document.createElement("nav"));
    navbar.className = "navbar";
    navbar.getBoundingClientRect = () => ({ top: 0, bottom: 72, height: 72 });
    const box = { top: 300, bottom: 720, left: 0, right: 460, width: 460, height: 420 };
    vi.spyOn(HTMLDialogElement.prototype, "getBoundingClientRect").mockReturnValue(box);
    const { user } = open(json({ ventures: FEED }));
    await waitFor(() => expect(shown()).toHaveLength(2));
    await user.click(screen.getByRole("button", { name: "Filters" }));
    const popup = screen.getByRole("dialog", { name: "Filters" });
    // All the height between the navbar and the bottom of the window, and no more.
    expect(popup.style.getPropertyValue("--filter-fit")).toBe(`${400 - 72 - 32}px`);
    expect(popup.style.scrollMarginTop).toBe("88px");
    navbar.remove();
    vi.restoreAllMocks();
  });

  it("follows the phone query while open, as when a phone turns", async () => {
    const turn = phoneQuery(true);
    const scrolled = vi.spyOn(Element.prototype, "scrollIntoView");
    const { user } = open(json({ ventures: FEED }));
    await waitFor(() => expect(shown()).toHaveLength(2));
    await user.click(screen.getByRole("button", { name: "Filters" }));
    const popup = screen.getByRole("dialog", { name: "Filters" });
    expect(document.documentElement.style.overflow).toBe("hidden");
    expect(scrolled).not.toHaveBeenCalled();
    // Landscape: a panel under the button, with the page free to scroll to it.
    turn(false);
    expect(document.documentElement.style.overflow).toBe("");
    expect(popup).not.toHaveAttribute("aria-modal");
    expect(document.querySelector("[inert]")).toBeNull();
    expect(scrolled).toHaveBeenCalledWith({ block: "nearest" });
    turn(true);
    expect(document.documentElement.style.overflow).toBe("hidden");
    expect(popup).toHaveAttribute("aria-modal", "true");
    await user.keyboard("{Escape}");
    expect(turn.listening()).toBe(0);
    expect(document.documentElement.style.overflow).toBe("");
    vi.restoreAllMocks();
  });

  it("makes the phone sheet modal, with the page behind it inert", async () => {
    phoneQuery(true);
    const { user } = open(json({ ventures: FEED }));
    await waitFor(() => expect(shown()).toHaveLength(2));
    const toggle = screen.getByRole("button", { name: "Filters" });
    await user.click(toggle);
    const popup = screen.getByRole("dialog", { name: "Filters" });
    expect(popup).toHaveAttribute("aria-modal", "true");
    const search = screen.getByRole("searchbox", { name: "Search ventures" });
    expect(search.closest("[inert]")).not.toBeNull();
    expect(toggle.closest("[inert]")).not.toBeNull();
    expect(screen.getByTestId("address").closest("[inert]")).not.toBeNull();
    expect(popup.closest("[inert]")).toBeNull();
    expect(document.querySelector(".filter-popover-backdrop").closest("[inert]")).toBeNull();
    await user.click(within(popup).getByRole("button", { name: "Show 2 ventures" }));
    expect(document.querySelector("[inert]")).toBeNull();
    expect(toggle).toHaveFocus();

    // On a wide screen the panel stays in place, not modal.
    phoneQuery(false);
    await user.click(toggle);
    expect(screen.getByRole("dialog", { name: "Filters" })).not.toHaveAttribute("aria-modal");
    expect(document.querySelector("[inert]")).toBeNull();
  });

  it("keeps keyboard focus when a chip or Clear all is used", async () => {
    const { user } = open(
      json({ ventures: RICH_FEED }),
      "/studentVentures?sector=AI&sector=Climate&status=active",
    );
    await waitFor(() => expect(shown()).toEqual(["Greenloop"]));
    screen.getByRole("button", { name: "Remove AI" }).focus();
    await user.keyboard("{Enter}");
    // The chip that took its place has focus, then the one before, then the Filters button.
    expect(screen.getByRole("button", { name: "Remove Climate" })).toHaveFocus();
    screen.getByRole("button", { name: "Remove Active" }).focus();
    await user.keyboard("{Enter}");
    expect(screen.getByRole("button", { name: "Remove Climate" })).toHaveFocus();
    await user.keyboard("{Enter}");
    expect(address()).toBe("");
    expect(screen.getByRole("button", { name: "Filters" })).toHaveFocus();

    await user.click(screen.getByRole("button", { name: "Filters" }));
    const popup = screen.getByRole("dialog", { name: "Filters" });
    await user.click(within(popup).getByRole("button", { name: "Active" }));
    const clear = within(popup).getByRole("button", { name: "Clear all" });
    clear.focus();
    await user.keyboard("{Enter}");
    expect(address()).toBe("");
    expect(clear).toHaveFocus();
    expect(clear).toHaveAttribute("aria-disabled", "true");
  });

  it("builds a change on the one just before it", async () => {
    const { user } = open(
      json({ ventures: RICH_FEED }),
      "/studentVentures?sector=AI&status=active&sort=name",
    );
    await waitFor(() => expect(shown()).toEqual([]));
    await user.click(screen.getByRole("button", { name: "Filters, 2 on" }));
    const clear = within(screen.getByRole("dialog")).getByRole("button", { name: "Clear all" });
    const search = screen.getByRole("searchbox", { name: "Search ventures" });
    // Both in one go, before the page shows the first.
    act(() => {
      clear.click();
      fireEvent.change(search, { target: { value: "zz" } });
    });
    expect(address()).toBe("?q=zz");
  });

  it("counts two quick changes to the same field", async () => {
    const { user } = open(json({ ventures: RICH_FEED }), "/studentVentures?sector=Climate");
    await waitFor(() => expect(shown()).toEqual(["Greenloop"]));
    await user.click(screen.getByRole("button", { name: "Filters, 1 on" }));
    const sectors = within(screen.getByRole("group", { name: "Sectors" }));
    // Both in one go, before the page shows the first.
    act(() => {
      sectors.getByRole("button", { name: "AI" }).click();
      sectors.getByRole("button", { name: "Education" }).click();
    });
    expect(address()).toBe("?sector=Climate&sector=AI&sector=Education");
    await user.keyboard("{Escape}");
    act(() => {
      screen.getByRole("button", { name: "Remove AI" }).click();
      screen.getByRole("button", { name: "Remove Education" }).click();
    });
    expect(address()).toBe("?sector=Climate");
  });

  it("trims a hand-written program, drops an empty one and caps a long one", async () => {
    open(json({ ventures: RICH_FEED }), "/studentVentures?program=%20%20%20");
    await waitFor(() => expect(shown()).toHaveLength(3));
    expect(screen.queryByRole("list", { name: "Filters on" })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Filters" })).toBeInTheDocument();
    cleanup();

    open(json({ ventures: RICH_FEED }), `/studentVentures?program=${"Lab".repeat(100)}%20`);
    await waitFor(() => expect(shown()).toEqual([]));
    const chip = within(screen.getByRole("list", { name: "Filters on" })).getAllByRole("button")[0];
    expect(chip).toHaveAccessibleName(`Remove ${"Lab".repeat(20)}`);
    // And a long chip wraps instead of running off the page.
    const css = readFileSync(join(import.meta.dirname, "../shared/VentureFilters.css"), "utf8");
    expect(css).toMatch(/\.filter-tag \{[^}]*overflow-wrap: anywhere;/);
    expect(css).toMatch(/\.filter-tags li \{[^}]*max-width: 100%;/);
  });

  it("keeps every character typed quickly, and follows the address when it changes", async () => {
    const { user } = open(json({ ventures: RICH_FEED }), "/studentVentures?q=tide");
    await waitFor(() => expect(shown()).toEqual(["Tide&Table"]));
    const search = screen.getByRole("searchbox", { name: "Search ventures" });
    expect(search).toHaveValue("tide");
    await user.clear(search);
    // Keys faster than the address: each one adds to what the box shows.
    act(() => {
      for (const key of "compost") {
        fireEvent.change(search, { target: { value: search.value + key } });
      }
    });
    expect(search).toHaveValue("compost");
    expect(address()).toBe("?q=compost");
    expect(shown()).toEqual(["Greenloop"]);
    // A change elsewhere keeps the search, and the box shows what the address holds.
    await user.click(screen.getByRole("button", { name: "Filters" }));
    await user.click(screen.getByRole("button", { name: "Climate" }));
    expect(address()).toBe("?q=compost&sector=Climate");
    expect(search).toHaveValue("compost");
    await user.keyboard("{Escape}");
    await user.click(screen.getByRole("button", { name: "Open a shared link" }));
    expect(address()).toBe("?q=brigh");
    expect(search).toHaveValue("brigh");
  });

  it("leaves out sectors and statuses no venture can have", async () => {
    open(json({ ventures: RICH_FEED }), "/studentVentures?status=bogus&sector=Nonexistent");
    await waitFor(() => expect(shown()).toHaveLength(3));
    expect(screen.queryByRole("list", { name: "Filters on" })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Filters" })).toBeInTheDocument();
  });

  it("searches names, one-liners and founders", async () => {
    const { user } = open(json({ ventures: RICH_FEED }));
    await waitFor(() => expect(shown()).toHaveLength(3));
    const search = screen.getByRole("searchbox", { name: "Search ventures" });
    await user.type(search, "riley");
    expect(shown()).toEqual(["Tide&Table"]);
    await user.clear(search);
    await user.type(search, "compost");
    expect(shown()).toEqual(["Greenloop"]);
    expect(address()).toBe("?q=compost");
  });

  it("filters and searches the static list when the portal can't be reached", async () => {
    const { user } = open(() => Promise.reject(new TypeError("offline")));
    await act(async () => {});
    expect(shown()).toEqual(["Ledgerly", "Tide & Table"]);
    await user.click(screen.getByRole("button", { name: "Filters" }));
    const popup = screen.getByRole("dialog", { name: "Filters" });
    // The static list has sectors but no status, program or hiring.
    expect(
      within(within(popup).getByRole("group", { name: "Sectors" }))
        .getAllByRole("button")
        .map((b) => b.textContent),
    ).toEqual(["Fintech", "Hospitality", "Media"]);
    expect(within(popup).queryByRole("group", { name: "Status" })).not.toBeInTheDocument();
    await user.click(within(popup).getByRole("button", { name: "Media" }));
    expect(shown()).toEqual(["Tide & Table"]);
    await user.click(within(popup).getByRole("button", { name: "A to Z" }));
    await user.click(within(popup).getByRole("button", { name: "Media" }));
    expect(shown()).toEqual(["Ledgerly", "Tide & Table"]);
    await user.keyboard("{Escape}");
    await user.type(screen.getByRole("searchbox", { name: "Search ventures" }), "sam");
    expect(shown()).toEqual(["Tide & Table"]);
  });

  it("opens a venture as a modal dialog, with focus inside, and gives focus back", async () => {
    const showModal = vi.spyOn(HTMLDialogElement.prototype, "showModal");
    const focus = vi.spyOn(HTMLElement.prototype, "focus");
    const { user } = open(json({ ventures: [] }));
    const opener = screen.getByRole("button", { name: "Read more about Ledgerly" });
    opener.focus();
    await user.keyboard("{Enter}");
    const dialog = await screen.findByRole("dialog", { name: "Ledgerly" });
    expect(showModal).toHaveBeenCalledTimes(1);
    expect(dialog).toHaveAttribute("open");
    expect(within(dialog).getByRole("button", { name: "Back" })).toHaveFocus();
    // Back is at the bottom: on a short screen the modal opens at its top, not scrolled to it.
    expect(focus).toHaveBeenCalledWith({ preventScroll: true });
    expect(dialog.scrollTop).toBe(0);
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

describe("Student Ventures images", () => {
  const RED = [200, 30, 40, 255];

  it("shows a wide logo whole on its own color, and keeps the hover color from it", async () => {
    // A red wordmark on white, cut close.
    mockCanvas(wordmark(RED, [255, 255, 255, 255]));
    open(json({ ventures: [] }));
    const ledgerly = card("Ledgerly");
    const image = within(ledgerly).getByRole("img", { name: "Ledgerly" });
    expect(image).not.toHaveClass("is-shown");
    expect(ledgerly.style.getPropertyValue("--venture-average")).toBe("#111111");

    loadImage(image, 872, 180);
    expect(image).toHaveClass("venture-img", "is-shown", "is-contain");
    expect(image).toHaveStyle({ backgroundColor: "#ffffff" });
    // The hover tint still comes from the image: its red, darkened for white text.
    expect(ledgerly.style.getPropertyValue("--venture-average")).toMatch(/^rgb\(\d+, \d+, \d+\)$/);
    expect(ledgerly.style.getPropertyValue("--venture-button-color")).toBe(
      ledgerly.style.getPropertyValue("--venture-average"),
    );
  });

  it("fills the card with a designed card near its shape", async () => {
    mockCanvas(paintPixels(64, 64, () => RED));
    open(json({ ventures: [] }));
    const image = within(card("Ledgerly")).getByRole("img");
    loadImage(image, 1200, 800);
    expect(image).toHaveAttribute("data-fit", "cover");
    expect(image).toHaveClass("is-shown");
  });

  it("shows the name, as with no logo, when the image fails to load", async () => {
    open(json({ ventures: [] }));
    const ledgerly = card("Ledgerly");
    fireEvent.error(within(ledgerly).getByRole("img"));
    expect(within(ledgerly).queryByRole("img")).not.toBeInTheDocument();
    expect(ledgerly.querySelector(".venture-img-name")).toHaveTextContent("Ledgerly");
    // The card still opens; its dialog has no image.
    fireEvent.click(within(ledgerly).getByRole("button", { name: "Read more about Ledgerly" }));
    const dialog = await screen.findByRole("dialog", { name: "Ledgerly" });
    fireEvent.error(within(dialog).getByRole("img"));
    expect(within(dialog).queryByRole("img")).not.toBeInTheDocument();
  });

  it("fits the image in the venture's dialog too", async () => {
    mockCanvas(wordmark([250, 250, 250, 255]));
    open(json({ ventures: [] }));
    fireEvent.click(screen.getByRole("button", { name: "Read more about Ledgerly" }));
    const dialog = await screen.findByRole("dialog", { name: "Ledgerly" });
    const image = within(dialog).getByRole("img", { name: "Ledgerly" });
    expect(image).toHaveClass("venture-modal-img");
    loadImage(image, 900, 169);
    expect(image).toHaveClass("is-shown", "is-contain");
    expect(image).toHaveStyle({ backgroundColor: "#111111" });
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

  it("keeps what the filters read, and drops values the feed should never send", () => {
    const [good, odd] = feedVentures(
      [],
      [
        {
          name: "Brightpath",
          status: "acquired",
          foundedYear: 2025,
          programs: ["eLab", " ", "Pre-eLab"],
          hiring: true,
        },
        { name: "Oddity", status: "sold", foundedYear: "2025", programs: "eLab", hiring: "yes" },
      ],
    );
    expect(good).toMatchObject({
      status: "acquired",
      foundedYear: 2025,
      programs: ["eLab", "Pre-eLab"],
      hiring: true,
    });
    expect(odd.status).toBeUndefined();
    expect(odd.foundedYear).toBeUndefined();
    expect(odd.programs).toBeUndefined();
    expect(odd.hiring).toBeUndefined();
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
