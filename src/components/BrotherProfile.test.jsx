import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";
import BrotherDetails from "../shared/BrotherDetails";
import BrotherProfile from "./BrotherProfile";
import { brotherSlug, forgetBrothersPage } from "./brothersPage";

// Made-up people: the repository is public. The page reads this list in place of
// BrothersData.js when the feed fails or is empty: an e-board member who is also in their
// class, and an entry the static list hides.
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
    siteNote: "Currently Away",
    photoFocus: 30,
    photoUrl: "/api/portal/public/people/p_aaaaaaaaaa/photo",
    email: "ada@example.com",
  },
  { id: "p_bbbbbbbbbb", name: "Bo Example", pledgeClass: "Theta", majors: "History" },
  { id: "p_cccccccccc", name: "Sam Example", pledgeClass: "Theta", majors: "Physics" },
  { id: "p_dddddddddd", name: "Sam Example", pledgeClass: "Xi", majors: "Music" },
  { id: "p_eeeeeeeeee", name: "Zoë Example", pledgeClass: "Xi" },
  { id: "p_ffffffffff", name: "★", pledgeClass: "Xi" },
  { id: "p_gggggggggg", name: "Noa Example", pledgeClass: null, gradYear: 2029 },
];

const json = (body, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

function open(path, answer = json({ people: FEED })) {
  const fetch = vi.fn(async () => (typeof answer === "function" ? answer() : answer));
  vi.stubGlobal("fetch", fetch);
  render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route path="/brothers/:slug" element={<BrotherProfile />} />
        <Route path="/brothers" element={<p>All the cards</p>} />
      </Routes>
    </MemoryRouter>,
  );
  return fetch;
}

const line = (label) => screen.getByText(`${label}:`).parentElement;

afterEach(() => {
  vi.unstubAllGlobals();
  forgetBrothersPage();
});

describe("BrotherProfile", () => {
  it("shows a brother's page from the portal's feed", async () => {
    const fetch = open("/brothers/ada-example");
    expect(await screen.findByRole("heading", { level: 1, name: "Ada Example" })).toBeVisible();
    expect(fetch).toHaveBeenCalledWith("/api/portal/public/people", expect.anything());
    expect(screen.getByText("VP Finance")).toHaveClass("m-role");
    expect(screen.getByText("Currently Away")).toHaveClass("member-extra");
    expect(screen.getByText("Xi Class · Class of 2028")).toBeInTheDocument();
    expect(line("Major")).toHaveTextContent("Major: Computer Science");
    expect(line("Minor")).toHaveTextContent("Minor: Business");
    expect(line("Involvements")).toHaveTextContent("Robotics");
    expect(line("Hobbies")).toHaveTextContent("Sailing");
    expect(within(line("Email")).getByRole("link")).toHaveAttribute(
      "href",
      "mailto:ada@example.com",
    );
    expect(screen.getByRole("link", { name: "Contact" })).toHaveAttribute(
      "href",
      "mailto:ada@example.com",
    );
    const photo = screen.getByRole("img", { name: "Ada Example" });
    expect(photo).toHaveAttribute("src", "/api/portal/public/people/p_aaaaaaaaaa/photo");
    expect(photo.style.objectPosition).toBe("center 30%");
    expect(screen.getByRole("link", { name: "All brothers" })).toHaveAttribute("href", "/brothers");
  });

  it("shows the static list's headshot in place of an upload that doesn't load", async () => {
    const photoUrl = "/api/portal/public/people/p_hhhhhhhhhh/photo";
    const lost = { id: "p_hhhhhhhhhh", name: "Pat Static", pledgeClass: "Xi", photoUrl };
    open("/brothers/pat-static", json({ people: [...FEED, lost] }));
    const photo = await screen.findByRole("img", { name: "Pat Static" });
    expect(photo).toHaveAttribute("src", photoUrl);
    fireEvent.error(photo);
    await waitFor(() => expect(photo).toHaveAttribute("src", "/headshots-fall2026/pat.webp"));
    // The photo and the board role come from the static list, the rest from the feed.
    expect(screen.getByText("Xi Class")).toBeInTheDocument();
    expect(screen.getByText("President")).toHaveClass("m-role");
    expect(screen.queryByText("Economics")).not.toBeInTheDocument();
  });

  it("shows no role from the portal for someone who isn't on the site's board", async () => {
    const pat = { id: "p_hhhhhhhhhh", name: "Pat Static", pledgeClass: "Xi", siteRole: "VP Tech" };
    open("/brothers/ada-example", json({ people: [...FEED, pat] }));
    expect(await screen.findByRole("heading", { level: 1, name: "Ada Example" })).toBeVisible();
    expect(screen.queryByText("VP Finance")).not.toBeInTheDocument();
  });

  it("leaves out what a brother left empty, the email included", async () => {
    open("/brothers/bo-example");
    expect(await screen.findByRole("heading", { level: 1, name: "Bo Example" })).toBeVisible();
    expect(document.title).toBe("Bo Example | ENT at Cornell");
    expect(screen.getByText("Theta Class")).toBeInTheDocument();
    expect(line("Major")).toHaveTextContent("History");
    for (const label of ["Involvements:", "Hobbies:", "Email:"]) {
      expect(screen.queryByText(label)).not.toBeInTheDocument();
    }
    expect(screen.queryByRole("link", { name: "Contact" })).not.toBeInTheDocument();
    expect(screen.getByRole("img", { name: "Bo Example" })).toHaveAttribute("src", "/emblem.svg");
  });

  it("names no class for a brother the feed lists without one", async () => {
    open("/brothers/noa-example");
    expect(await screen.findByRole("heading", { level: 1, name: "Noa Example" })).toBeVisible();
    expect(screen.getByText("Class of 2029")).toHaveClass("m-profile-class");
    expect(screen.queryByText(/More brothers/)).not.toBeInTheDocument();
  });

  it("gives two brothers with the same name their own pages", async () => {
    open("/brothers/sam-example");
    expect(await screen.findByText(/Physics/)).toBeInTheDocument();
    expect(screen.getByText("Theta Class")).toBeInTheDocument();
  });

  it("opens the second brother of a name at -2, in any letter case", async () => {
    open("/brothers/SAM-EXAMPLE-2");
    expect(await screen.findByText(/Music/)).toBeInTheDocument();
    expect(screen.getByText("Xi Class")).toBeInTheDocument();
  });

  it("drops accents from an address, and uses the id for a name with no letters to use", async () => {
    expect(brotherSlug("Zoë Example")).toBe("zoe-example");
    expect(brotherSlug("Abe Zinn-Lippard")).toBe("abe-zinn-lippard");
    expect(brotherSlug("★")).toBe("");
    open("/brothers/p-ffffffffff");
    expect(await screen.findByRole("heading", { level: 1, name: "★" })).toBeVisible();
  });

  it("says so for a brother the site doesn't list, with a way back", async () => {
    open("/brothers/nobody-example");
    expect(
      await screen.findByRole("heading", { level: 1, name: "Brother not found" }),
    ).toBeVisible();
    expect(screen.getByRole("link", { name: "See all brothers" })).toHaveAttribute(
      "href",
      "/brothers",
    );
  });

  it("uses the static list when the feed fails, joining a board member's two entries", async () => {
    open("/brothers/pat-static", () => Promise.reject(new TypeError("offline")));
    expect(await screen.findByRole("heading", { level: 1, name: "Pat Static" })).toBeVisible();
    expect(screen.getByText("President")).toBeInTheDocument();
    expect(screen.getByText("Theta Class · Class of 2027")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Contact" })).toHaveAttribute(
      "href",
      "mailto:ps1@example.com",
    );
  });

  it("leaves out an entry the static list hides", async () => {
    open("/brothers/hid-static", json({ people: [] }));
    expect(
      await screen.findByRole("heading", { level: 1, name: "Brother not found" }),
    ).toBeVisible();
  });
});

describe("BrotherDetails", () => {
  it("names the brother at the heading it is given, and can leave the photo out", () => {
    render(
      <BrotherDetails
        name="Nia New"
        year="2030"
        major="Information Science"
        hobbies=" "
        heading="h4"
        showPhoto={false}
      />,
    );
    expect(screen.getByRole("heading", { level: 4, name: "Nia New" })).toBeInTheDocument();
    expect(screen.getByText("Class of 2030")).toBeInTheDocument();
    expect(screen.queryByText("Hobbies:")).not.toBeInTheDocument();
    expect(screen.queryByRole("img")).not.toBeInTheDocument();
  });
});
