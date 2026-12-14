import { cleanup, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import BrotherCard from "./BrotherCard";
import Brothers from "./Brothers";
import { feedBrothers, safePhoto } from "./brothersFeed";

// Made-up people: the repository is public. The page reads this list in place of
// BrothersData.js while the feed loads and when it fails or is empty.
vi.mock("./BrothersData", () => ({
  eboard: [
    {
      role: "President",
      name: "Pat Static",
      email: "ps1@example.com",
      year: "2027",
      major: "Economics",
      involvement: "Debate",
      hobbies: "Chess",
      image: "/headshots-fall2026/pat.webp",
    },
  ],
  brotherhood: [
    {
      className: "Theta Class",
      members: [
        {
          name: "Pat Static",
          email: "ps1@example.com",
          image: "/headshots-fall2026/pat.webp",
        },
        { name: "Hid Static", email: "hs1@example.com", hidden: true, image: "/x.webp" },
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

function open(answer) {
  const fetch = vi.fn(async () => (typeof answer === "function" ? answer() : answer));
  vi.stubGlobal("fetch", fetch);
  render(<Brothers />);
  return fetch;
}

const names = (container) =>
  [...container.querySelectorAll(".m-name")].map((element) => element.textContent);
const section = (title) => screen.getByRole("heading", { name: title }).nextElementSibling;

afterEach(() => vi.unstubAllGlobals());

describe("Brothers", () => {
  it("shows the portal's feed: the e-board in order, then each class oldest first", async () => {
    const fetch = open(json({ people: FEED }));
    await screen.findByRole("heading", { name: "Xi Class" });
    const [url, init] = fetch.mock.calls[0];
    expect(url).toBe("/api/portal/public/people");
    expect(init.credentials).toBe("omit");
    expect(screen.queryByText("Pat Static")).not.toBeInTheDocument();

    const eboard = section("EXECUTIVE BOARD");
    expect(names(eboard)).toEqual(["Bo Example", "Ada Example"]);
    expect([...eboard.querySelectorAll(".m-role")].map((role) => role.textContent)).toEqual([
      "President",
      "VP Finance",
    ]);
    const classes = [...document.querySelectorAll(".m-class-title")].map((h) => h.textContent);
    expect(classes).toEqual(["Theta Class", "Xi Class", "More brothers"]);
    expect(names(section("Xi Class"))).toEqual(["Abe Example", "Ada Example", "Cy Example"]);

    // The email and its button only when the member shows it; the photo where they put it.
    const ada = section("Xi Class").querySelectorAll(".m-card")[1];
    expect(ada.querySelector(".m-btn")).toHaveAttribute("href", "mailto:ada@example.com");
    expect(ada.querySelector("img")).toHaveAttribute(
      "src",
      "/api/portal/public/people/p_aaaaaaaaaa/photo",
    );
    expect(ada.querySelector("img").style.objectPosition).toBe("center 30%");
    const bo = section("Theta Class").querySelector(".m-card");
    expect(bo.querySelector(".m-btn")).toBeNull();
    // A photo the page can't trust shows the emblem.
    const cy = section("Xi Class").querySelectorAll(".m-card")[2];
    expect(cy.querySelector("img")).toHaveAttribute("src", "/emblem.svg");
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
      expect(names(await waitFor(() => section("EXECUTIVE BOARD")))).toEqual(["Pat Static"]);
      expect(names(section("Theta Class"))).toEqual(["Pat Static"]);
      expect(screen.queryByText("Hid Static")).not.toBeInTheDocument();
      expect(screen.getAllByRole("link", { name: "Contact" })[0]).toHaveAttribute(
        "href",
        "mailto:ps1@example.com",
      );
      cleanup();
    }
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

  it("leaves out the rows a member left empty", async () => {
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
    const rows = (card) => [...card.querySelectorAll(".m-line")].map((line) => line.textContent);
    expect(rows(ada)).toEqual(["Year: 2030"]);
    expect(rows(bo)).toEqual(["Major/Minor: Music"]);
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
  it("leaves out a labeled line with nothing in it", () => {
    render(<BrotherCard name="Nia New" year="2030" major="Information Science" hobbies=" " />);
    expect(screen.getByText("Year:")).toBeInTheDocument();
    expect(screen.getByText("Major/Minor:").parentElement).toHaveTextContent(
      "Major/Minor: Information Science",
    );
    expect(screen.queryByText("Involvements:")).not.toBeInTheDocument();
    expect(screen.queryByText("Hobbies:")).not.toBeInTheDocument();
  });

  it("shows the club's emblem whole on a card with no photo, and crops only a photo", () => {
    render(<BrotherCard name="Nia New" image="/emblem.svg" />);
    render(<BrotherCard name="Pat Photo" image="/headshots-fall2026/pat.webp" />);
    expect(screen.getByRole("img", { name: "Nia New" })).toHaveClass("m-card-emblem");
    expect(screen.getByRole("img", { name: "Pat Photo" })).not.toHaveClass("m-card-emblem");
  });
});
