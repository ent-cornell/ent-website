import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { Link, MemoryRouter, Route, Routes, useNavigate } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";
import BrotherCard from "../shared/BrotherCard";
import BrotherProfile from "./BrotherProfile";
import Brothers from "./Brothers";
import { cardLine } from "../shared/brotherText";
import { classTitle } from "../shared/classTitle";
import { feedBrothers, safePhoto } from "./brothersFeed";
import { forgetBrothersPage } from "./brothersPage";

// Made-up people: the repository is public. The page reads this list in place of
// BrothersData.js when the feed fails or is empty: an e-board member who is also in their
// class, with another photo there, an entry the static list hides, and one with no headshot.
vi.mock("./BrothersData", () => ({
  eboard: [
    {
      role: "President",
      name: "Pat Static",
      linkedin: "https://www.linkedin.com/in/pat-static/",
      email: "ps1@example.com",
      year: "2027",
      major: "Economics",
      involvement: "Debate",
      hobbies: "Chess",
      image: "/headshots-fall2026/pat.webp",
      style: { objectPosition: "center 12%" },
    },
  ],
  brotherhood: [
    {
      className: "Theta Class",
      members: [
        {
          name: "Pat Static",
          email: "ps1@example.com",
          image: "/headshots-fall2025/pat.webp",
        },
        { name: "Hid Static", email: "hs1@example.com", hidden: true, image: "/x.webp" },
      ],
    },
    { className: "Iota Class", members: [{ name: "Nim Static" }] },
    {
      className: "Xi Class",
      members: [
        { name: "Sho Static", show: true, year: "2028" },
        { name: "Pho Static", sitePhoto: true, image: "/headshots-fall2026/pho.webp" },
      ],
    },
  ],
}));

const FEED = [
  {
    id: "p_aaaaaaaaaa",
    name: "Ada Example",
    pledgeClass: "Xi",
    gradYear: 2028,
    majors: "Computer Science",
    minors: "Business",
    involvement: "Robotics",
    hobbies: "Sailing",
    siteRole: "VP Finance",
    siteRoleOrder: 2,
    photoFocus: 30,
    photoUrl: "/api/portal/public/people/p_aaaaaaaaaa/photo",
    email: "ada@example.com",
  },
  {
    id: "p_bbbbbbbbbb",
    name: "Bo Example",
    pledgeClass: "Theta",
    gradYear: 2027,
    siteRole: "President",
    siteRoleOrder: 1,
    photoUrl: "/headshots-fall2026/bo.webp",
    email: null,
  },
  { id: "p_cccccccccc", name: "Cy Example", pledgeClass: "Xi", photoUrl: "javascript:alert(1)" },
  { id: "p_dddddddddd", name: "Dee Example", pledgeClass: null },
  { id: "p_eeeeeeeeee", name: "Abe Example", pledgeClass: "Xi" },
];

const json = (body, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

// A brother's page that only goes back, the way the browser's Back button does.
function BackPage() {
  const navigate = useNavigate();
  return (
    <button type="button" onClick={() => navigate(-1)}>
      Back
    </button>
  );
}

function open(answer, profile = <BackPage />, navbar = null) {
  const fetch = vi.fn(async () => (typeof answer === "function" ? answer() : answer));
  vi.stubGlobal("fetch", fetch);
  render(
    <MemoryRouter initialEntries={["/brothers"]}>
      {navbar}
      <Routes>
        <Route path="/brothers" element={<Brothers />} />
        <Route path="/brothers/:slug" element={profile} />
      </Routes>
    </MemoryRouter>,
  );
  return fetch;
}

const names = (container) =>
  [...container.querySelectorAll(".m-name")].map((element) => element.textContent);
const section = (title) => screen.getByRole("heading", { name: title }).nextElementSibling;

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  sessionStorage.clear();
  forgetBrothersPage();
});

describe("Brothers", () => {
  it("shows the portal's feed: the e-board in order, then each class newest first", async () => {
    const fetch = open(json({ people: FEED }));
    await screen.findByRole("heading", { name: "Xi Class" });
    const [url, init] = fetch.mock.calls[0];
    expect(url).toBe("/api/portal/public/people");
    expect(init.credentials).toBe("omit");
    expect(screen.queryByText("Pat Static")).not.toBeInTheDocument();

    const eboard = section("Executive board");
    expect(names(eboard)).toEqual(["Bo Example", "Ada Example"]);
    expect([...eboard.querySelectorAll(".m-role")].map((role) => role.textContent)).toEqual([
      "President",
      "VP Finance",
    ]);
    const classes = [...document.querySelectorAll(".m-class-title")].map((h) => h.textContent);
    expect(classes).toEqual(["Xi Class", "Theta Class", "More brothers"]);
    expect(names(section("Xi Class"))).toEqual([
      "Abe Example",
      "Ada Example",
      "Cy Example",
      "Sho Static",
    ]);

    // Each card opens the brother's own page; the photo sits where they put it. The email is
    // on that page, not on the card.
    const ada = section("Xi Class").querySelectorAll(".m-card")[1];
    expect(ada.querySelector("a")).toHaveAttribute("href", "/brothers/ada-example");
    expect(ada.querySelector(".m-sub")).toHaveTextContent("Computer Science '28");
    expect(ada.querySelector("img")).toHaveAttribute(
      "src",
      "/api/portal/public/people/p_aaaaaaaaaa/photo",
    );
    expect(ada.querySelector("img").style.objectPosition).toBe("center 30%");
    expect(screen.queryByRole("link", { name: "Contact" })).not.toBeInTheDocument();
    // An e-board member's card on the board links to the same page as the one in their class.
    expect(eboard.querySelectorAll("a")[1]).toHaveAttribute("href", "/brothers/ada-example");
    // A photo the page can't trust shows the emblem.
    const cy = section("Xi Class").querySelectorAll(".m-card")[2];
    expect(cy.querySelector("img")).toHaveAttribute("src", "/emblem.svg");
  });

  it("takes the board from BrothersData.js and the rest of each card from the feed", async () => {
    const pat = {
      id: "p_ffffffffff",
      name: "Pat Static",
      pledgeClass: "Xi",
      siteRole: "Treasurer",
      siteRoleOrder: 3,
      photoUrl: "/api/portal/public/people/p_ffffffffff/photo",
    };
    const hidden = { id: "p_gggggggggg", name: "Hid Static", pledgeClass: "Iota" };
    open(json({ people: [...FEED, pat, hidden] }));
    await screen.findByRole("heading", { name: "Xi Class" });
    // Last board's roles in the feed (Bo, Ada) no longer count, and Pat's is the list's.
    const board = section("Executive board");
    expect(names(board)).toEqual(["Pat Static"]);
    expect(board.querySelector(".m-role")).toHaveTextContent("President");
    // Their LinkedIn is on the board card only.
    expect(screen.getByRole("link", { name: "Pat Static on LinkedIn" })).toHaveAttribute(
      "href",
      "https://www.linkedin.com/in/pat-static/",
    );
    expect(board.querySelector("img")).toHaveAttribute("src", pat.photoUrl);
    expect(names(section("Xi Class"))).toContain("Ada Example");
    // Hidden on the list: off the page, though the feed still has them, and so is their class.
    expect(screen.queryByText("Hid Static")).not.toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "Iota Class" })).not.toBeInTheDocument();
  });

  it("adds someone marked to show to their class, once, though the feed doesn't list them", async () => {
    open(json({ people: FEED }));
    await screen.findByRole("heading", { name: "Xi Class" });
    expect(names(section("Xi Class")).at(-1)).toBe("Sho Static");
    // Nobody else on the list joins them.
    expect(screen.queryByText("Nim Static")).not.toBeInTheDocument();
    cleanup();
    forgetBrothersPage();

    const own = { id: "p_ffffffffff", name: "Sho Static", pledgeClass: "Xi", gradYear: 2029 };
    open(json({ people: [...FEED, own] }));
    await screen.findByRole("heading", { name: "Xi Class" });
    expect(screen.getAllByText("Sho Static")).toHaveLength(1);
  });

  it("shows the list's photo for someone marked sitePhoto, not the one they uploaded", async () => {
    const pho = {
      id: "p_gggggggggg",
      name: "Pho Static",
      pledgeClass: "Xi",
      photoFocus: 80,
      photoUrl: "/api/portal/public/people/p_gggggggggg/photo",
    };
    open(json({ people: [...FEED, pho] }));
    const card = (await screen.findByText("Pho Static")).closest(".m-card");
    expect(card.querySelector("img")).toHaveAttribute("src", "/headshots-fall2026/pho.webp");
    expect(card.querySelector("img").style.objectPosition).toBe("");
  });

  it("shows no static card while the feed loads, so a member who turned theirs off stays off", async () => {
    let answer;
    open(() => new Promise((resolve) => (answer = resolve)));
    expect(screen.getByText("Loading the brotherhood.")).toBeInTheDocument();
    expect(screen.queryByText("Pat Static")).not.toBeInTheDocument();
    await waitFor(() => expect(answer).toBeTypeOf("function"));
    answer(json({ people: FEED }));
    await screen.findByRole("heading", { name: "Xi Class" });
    expect(screen.queryByText("Loading the brotherhood.")).not.toBeInTheDocument();
    expect(screen.queryByText("Pat Static")).not.toBeInTheDocument();
  });

  it("falls back to the static list when the feed fails or lists nobody", async () => {
    for (const answer of [
      json({ error: { code: "unavailable" } }, 503),
      json({ people: [] }),
      json({ nope: true }),
      () => Promise.reject(new TypeError("offline")),
    ]) {
      const fetch = open(answer);
      await waitFor(() => expect(fetch).toHaveBeenCalled());
      expect(names(await waitFor(() => section("Executive board")))).toEqual(["Pat Static"]);
      expect(names(section("Theta Class"))).toEqual(["Pat Static"]);
      expect(screen.queryByText("Hid Static")).not.toBeInTheDocument();
      expect(section("Theta Class").querySelector("a")).toHaveAttribute(
        "href",
        "/brothers/pat-static",
      );
      cleanup();
    }
  });

  // The portal's move to a new database left two uploaded photos behind, and their cards were
  // black boxes on the live page.
  it("shows the static list's headshot in place of an upload that doesn't load", async () => {
    const lost = {
      id: "p_ffffffffff",
      name: "Pat Static",
      pledgeClass: "Xi",
      siteRole: "Treasurer",
      siteRoleOrder: 3,
      photoFocus: 70,
      photoUrl: "/api/portal/public/people/p_ffffffffff/photo",
    };
    open(json({ people: [...FEED, lost] }));
    await screen.findByRole("heading", { name: "Xi Class" });
    const photos = () =>
      [...document.querySelectorAll(".m-card")]
        .filter((card) => card.querySelector(".m-name").textContent === "Pat Static")
        .map((card) => card.querySelector("img"));
    expect(photos().map((image) => image.getAttribute("src"))).toEqual([
      lost.photoUrl,
      lost.photoUrl,
    ]);

    // One failed load changes both of their cards, and the headshot comes with its own crop.
    fireEvent.error(photos()[0]);
    await waitFor(() => {
      for (const image of photos()) {
        expect(image).toHaveAttribute("src", "/headshots-fall2026/pat.webp");
        expect(image.style.objectPosition).toBe("center 12%");
      }
    });
    // Nobody else's card changes.
    const ada = section("Xi Class").querySelectorAll(".m-card")[1];
    expect(ada.querySelector("img")).toHaveAttribute("src", FEED[0].photoUrl);

    // When the headshot doesn't load either, the emblem shows, and it stays if that fails too.
    fireEvent.error(photos()[1]);
    await waitFor(() => {
      for (const image of photos()) expect(image).toHaveAttribute("src", "/emblem.svg");
    });
    await act(async () => fireEvent.error(photos()[0]));
    expect(photos()[0]).toHaveAttribute("src", "/emblem.svg");
  });

  it("shows the emblem for a lost photo when the static list has no headshot to show", async () => {
    const photoUrl = (id) => `/api/portal/public/people/${id}/photo`;
    const lost = [
      // Not on the static list, and there with no headshot.
      { id: "p_ffffffffff", name: "Ann Example", photoFocus: 30 },
      { id: "p_hhhhhhhhhh", name: "Nim Static" },
    ].map((person) => ({ ...person, pledgeClass: "Iota", photoUrl: photoUrl(person.id) }));
    open(json({ people: lost }));
    await screen.findByRole("heading", { name: "Iota Class" });
    const photos = () => [...section("Iota Class").querySelectorAll("img")];
    expect(names(section("Iota Class"))).toEqual(["Ann Example", "Nim Static"]);
    for (const image of photos()) fireEvent.error(image);
    await waitFor(() => {
      for (const image of photos()) {
        expect(image).toHaveAttribute("src", "/emblem.svg");
        expect(image).toHaveClass("m-card-emblem");
        expect(image.style.objectPosition).toBe("");
      }
    });
  });

  it("gives each brother their own stand-in when two cards share a lost photo", async () => {
    const photoUrl = "/headshots-fall2026/soon.webp";
    const people = [
      { id: "p_ffffffffff", name: "Ann Example", pledgeClass: "Iota", photoUrl },
      { id: "p_gggggggggg", name: "Pat Static", pledgeClass: "Iota", photoUrl },
    ];
    open(json({ people }));
    await screen.findByRole("heading", { name: "Iota Class" });
    const [ann, pat] = section("Iota Class").querySelectorAll("img");
    fireEvent.error(pat);
    await waitFor(() => expect(pat).toHaveAttribute("src", "/headshots-fall2026/pat.webp"));
    expect(ann).toHaveAttribute("src", "/emblem.svg");
  });

  it("leaves a brother's other photo alone when only one of the two doesn't load", async () => {
    open(json({ people: [] }));
    await screen.findByRole("heading", { name: "Theta Class" });
    const onBoard = section("Executive board").querySelector("img");
    const inClass = section("Theta Class").querySelector("img");
    fireEvent.error(onBoard);
    await waitFor(() => expect(onBoard).toHaveAttribute("src", "/emblem.svg"));
    expect(inClass).toHaveAttribute("src", "/headshots-fall2025/pat.webp");
  });

  it("returns to the same spot on the page after Back from a brother's page", async () => {
    const user = userEvent.setup();
    const scrollTo = vi.spyOn(window, "scrollTo").mockImplementation(() => {});
    // A fresh answer each time: the page reads the feed again when it opens again.
    open(() => json({ people: FEED }));
    await screen.findByRole("heading", { name: "Xi Class" });
    vi.spyOn(window, "scrollY", "get").mockReturnValue(1800);
    await user.click(section("Xi Class").querySelectorAll(".m-card a")[1]);
    vi.spyOn(window, "scrollY", "get").mockReturnValue(0);
    await user.click(await screen.findByRole("button", { name: "Back" }));
    await screen.findByRole("heading", { name: "Xi Class" });
    await waitFor(() => expect(scrollTo).toHaveBeenCalledWith(0, 1800));
    // Only once: the next visit opens at the top.
    expect(sessionStorage.length).toBe(0);
  });

  it("gives focus back to the card that was opened, not its twin on the e-board", async () => {
    const user = userEvent.setup();
    vi.spyOn(window, "scrollTo").mockImplementation(() => {});
    open(() => json({ people: FEED }));
    await screen.findByRole("heading", { name: "Xi Class" });
    vi.spyOn(window, "scrollY", "get").mockReturnValue(1800);
    const card = section("Xi Class").querySelectorAll(".m-card a")[1];
    card.focus();
    await user.keyboard("{Enter}");
    vi.spyOn(window, "scrollY", "get").mockReturnValue(0);
    await user.click(await screen.findByRole("button", { name: "Back" }));
    await waitFor(() => expect(section("Xi Class").querySelectorAll(".m-card a")[1]).toHaveFocus());
  });

  it("shows the feed's last list at once on the next visit, while it reads the feed again", async () => {
    const user = userEvent.setup();
    vi.spyOn(window, "scrollTo").mockImplementation(() => {});
    const fetch = open(() => json({ people: FEED }));
    await screen.findByRole("heading", { name: "Xi Class" });
    await user.click(section("Xi Class").querySelectorAll(".m-card a")[1]);
    fetch.mockImplementation(() => new Promise(() => {}));
    await user.click(await screen.findByRole("button", { name: "Back" }));
    expect(names(section("Xi Class"))).toEqual([
      "Abe Example",
      "Ada Example",
      "Cy Example",
      "Sho Static",
    ]);
    expect(screen.queryByText("Loading the brotherhood.")).not.toBeInTheDocument();
    await waitFor(() => expect(fetch).toHaveBeenCalledTimes(2));
  });

  it("keeps no static list for the next visit", async () => {
    const user = userEvent.setup();
    vi.spyOn(window, "scrollTo").mockImplementation(() => {});
    const fetch = open(() => Promise.reject(new TypeError("offline")));
    expect(names(await waitFor(() => section("Theta Class")))).toEqual(["Pat Static"]);
    await user.click(section("Theta Class").querySelector(".m-card a"));
    fetch.mockImplementation(() => new Promise(() => {}));
    await user.click(await screen.findByRole("button", { name: "Back" }));
    expect(screen.getByText("Loading the brotherhood.")).toBeInTheDocument();
    expect(screen.queryByText("Pat Static")).not.toBeInTheDocument();
  });

  it("returns to the same spot from a brother's page's All brothers link", async () => {
    const user = userEvent.setup();
    const scrollTo = vi.spyOn(window, "scrollTo").mockImplementation(() => {});
    open(() => json({ people: FEED }), <BrotherProfile />);
    await screen.findByRole("heading", { name: "Xi Class" });
    vi.spyOn(window, "scrollY", "get").mockReturnValue(1800);
    await user.click(section("Xi Class").querySelectorAll(".m-card a")[1]);
    vi.spyOn(window, "scrollY", "get").mockReturnValue(0);
    expect(await screen.findByRole("heading", { level: 1, name: "Ada Example" })).toBeVisible();
    await user.click(screen.getByRole("link", { name: "All brothers" }));
    await screen.findByRole("heading", { name: "Xi Class" });
    await waitFor(() => expect(scrollTo).toHaveBeenCalledWith(0, 1800));
  });

  it("keeps the spot after a link to /brothers on /brothers itself", async () => {
    const user = userEvent.setup();
    const scrollTo = vi.spyOn(window, "scrollTo").mockImplementation(() => {});
    open(() => json({ people: FEED }), <BackPage />, <Link to="/brothers">Navbar Brothers</Link>);
    await screen.findByRole("heading", { name: "Xi Class" });
    // In the browser, the router writes the entry anew without the page's mark, then renders.
    window.history.replaceState({ idx: 0 }, "");
    await user.click(screen.getByRole("link", { name: "Navbar Brothers" }));
    vi.spyOn(window, "scrollY", "get").mockReturnValue(1800);
    await user.click(section("Xi Class").querySelectorAll(".m-card a")[1]);
    vi.spyOn(window, "scrollY", "get").mockReturnValue(0);
    await user.click(await screen.findByRole("button", { name: "Back" }));
    await screen.findByRole("heading", { name: "Xi Class" });
    await waitFor(() => expect(scrollTo).toHaveBeenCalledWith(0, 1800));
  });

  it("opens a new visit at the top, whatever spot an earlier visit kept", async () => {
    const user = userEvent.setup();
    const scrollTo = vi.spyOn(window, "scrollTo").mockImplementation(() => {});
    open(() => json({ people: FEED }));
    await screen.findByRole("heading", { name: "Xi Class" });
    vi.spyOn(window, "scrollY", "get").mockReturnValue(1800);
    await user.click(section("Xi Class").querySelectorAll(".m-card a")[1]);
    await screen.findByRole("button", { name: "Back" });
    expect(sessionStorage.length).toBe(1);
    // The visitor leaves the site from the brother's page and later types the address: a new
    // page load, whose history entry has nothing of the first visit, which the router also
    // reports as POP.
    cleanup();
    window.history.replaceState(null, "");
    vi.spyOn(window, "scrollY", "get").mockReturnValue(0);
    open(() => json({ people: FEED }));
    await screen.findByRole("heading", { name: "Xi Class" });
    await waitFor(() => expect(sessionStorage.length).toBe(0));
    expect(scrollTo).not.toHaveBeenCalledWith(0, 1800);
  });
});

describe("feedBrothers", () => {
  it("drops entries with no name, repeats and anything not an object", () => {
    const shown = feedBrothers([
      null,
      "x",
      { id: "p_aaaaaaaaaa", name: " " },
      { id: "p_bbbbbbbbbb", name: "Bo Example", pledgeClass: "Gamma Class", email: "a?b@x.com" },
      { id: "p_bbbbbbbbbb", name: "Bo Again" },
    ]);
    expect(shown.eboard).toEqual([]);
    expect(shown.brotherhood).toEqual([
      {
        className: "Gamma Class",
        members: [expect.objectContaining({ name: "Bo Example", email: undefined })],
      },
    ]);
  });

  it("puts a class under one heading however the portal spells it", () => {
    const { brotherhood } = feedBrothers([
      { id: "p_aaaaaaaaaa", name: "Ada Example", pledgeClass: "Kappa" },
      { id: "p_bbbbbbbbbb", name: "Bo Example", pledgeClass: "kappa  class" },
      { id: "p_cccccccccc", name: "Cy Example", pledgeClass: "KAPPA CLASS" },
      { id: "p_dddddddddd", name: "Dee Example", pledgeClass: "Iota" },
    ]);
    expect(brotherhood.map((group) => group.className)).toEqual(["Kappa Class", "Iota Class"]);
    expect(brotherhood[0].members.map((person) => person.name)).toEqual([
      "Ada Example",
      "Bo Example",
      "Cy Example",
    ]);
    expect(classTitle("alpha beta")).toBe("Alpha Beta Class");
    expect(classTitle("Founders")).toBe("Founders Class");
    expect(classTitle("Class")).toBe("Class");
  });

  it("orders each class by the card's class order, then by name, and shows its note", () => {
    const { eboard, brotherhood } = feedBrothers([
      { id: "p_aaaaaaaaaa", name: "Ada Example", pledgeClass: "Xi" },
      { id: "p_bbbbbbbbbb", name: "Bo Example", pledgeClass: "Xi", siteOrder: 2 },
      {
        id: "p_cccccccccc",
        name: "Cy Example",
        pledgeClass: "Xi",
        siteOrder: 1,
        siteNote: " Currently Away ",
      },
      { id: "p_dddddddddd", name: "Dee Example", pledgeClass: "Xi", siteOrder: 2 },
      { id: "p_eeeeeeeeee", name: "Eve Example", pledgeClass: "Xi", siteOrder: "1" },
    ]);
    expect(eboard).toEqual([]);
    const members = brotherhood[0].members;
    expect(members.map((m) => m.name)).toEqual([
      "Cy Example",
      "Bo Example",
      "Dee Example",
      "Ada Example",
      "Eve Example",
    ]);
    expect(members[0].extra).toBe("Currently Away");
    expect(members[1].extra).toBeUndefined();
  });

  it("puts the major and year under a name, or what the member gave of them", async () => {
    open(
      json({
        people: [
          { id: "p_aaaaaaaaaa", name: "Ada Example", pledgeClass: "Xi", gradYear: 2030 },
          { id: "p_bbbbbbbbbb", name: "Bo Example", pledgeClass: "Xi", minors: "Music" },
        ],
      }),
    );
    await screen.findByRole("heading", { name: "Xi Class" });
    const [ada, bo] = section("Xi Class").querySelectorAll(".m-card");
    expect(ada.querySelector(".m-sub")).toHaveTextContent("Class of 2030");
    expect(bo.querySelector(".m-sub")).toBeNull();
  });

  it("shows a card's note on the page", async () => {
    open(
      json({
        people: [{ id: "p_aaaaaaaaaa", name: "Ada Example", pledgeClass: "Xi", siteNote: "Away" }],
      }),
    );
    await screen.findByRole("heading", { name: "Xi Class" });
    expect(section("Xi Class").querySelector(".member-extra")).toHaveTextContent("Away");
  });

  it("trusts only site images and the feed's own photo route", () => {
    expect(safePhoto("/headshots-fall2026/a.webp")).toBe("/headshots-fall2026/a.webp");
    expect(safePhoto("/api/portal/public/people/p_aaaaaaaaaa/photo")).toBeDefined();
    for (const bad of ["/api/portal/photos/x", "https://elsewhere.example/a.png", "//x/a.png"]) {
      expect(safePhoto(bad)).toBeUndefined();
    }
  });
});

describe("BrotherCard", () => {
  it("writes the line under a name from the major and the graduation year", () => {
    // A no-break space keeps the year with the major's last word.
    expect(cardLine("Information Science", "2030")).toBe("Information Science\u00a0'30");
    expect(cardLine("Information Science", "")).toBe("Information Science");
    expect(cardLine(" ", "2030")).toBe("Class of 2030");
    expect(cardLine(undefined, undefined)).toBe("");
  });

  it("shows the club's emblem whole on a card with no photo, and crops only a photo", () => {
    const { container } = render(<BrotherCard name="Nia New" image="/emblem.svg" />);
    const { container: other } = render(
      <BrotherCard name="Pat Photo" image="/headshots-fall2026/pat.webp" />,
    );
    expect(container.querySelector("img")).toHaveClass("m-card-emblem");
    expect(other.querySelector("img")).not.toHaveClass("m-card-emblem");
    // The name is the card's text; with no page to open, the card is not a link.
    expect(screen.getByText("Nia New")).toBeInTheDocument();
    expect(screen.queryByRole("link")).not.toBeInTheDocument();
  });
});
