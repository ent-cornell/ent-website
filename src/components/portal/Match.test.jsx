import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import App from "../../App";

// A fake portal API. Every name and id here is made up: the repository is public.
const SIGNED_OUT = {
  authenticated: false,
  kind: null,
  role: null,
  status: null,
  account: null,
  person: null,
  expiresAt: null,
  features: { google: false, googleClientId: null },
};
const READER = { ...SIGNED_OUT, authenticated: true, kind: "password", role: "reader" };
const MEMBER = {
  ...READER,
  kind: "account",
  role: "member",
  status: "active",
  account: { id: "a_testaccount", personId: "p_patexample", role: "member", status: "active" },
};

const BOOTSTRAP = {
  people: [
    { id: "p_patexample", name: "Pat Example", status: "active" },
    {
      id: "p_samexample",
      name: "Sam Sample",
      status: "alumni",
      gradYear: 2021,
      pledgeClass: "Gamma",
      currentTitle: "Founder",
      currentCompany: "Fake Health Co",
      interests: ["Healthcare"],
    },
    { id: "p_lee0000000", name: "Lee Placeholder", status: "active" },
  ],
  ventures: [],
  contacts: [{ id: "c_alexvc0000", name: "Alex Investor", organization: "Fake Fund" }],
  interactions: [],
  competitions: [],
  resources: [],
  classes: [],
};
const MATCHES = {
  person: BOOTSTRAP.people[0],
  people: [
    {
      personId: "p_samexample",
      score: 5,
      reasons: ["Both in Healthcare", "Alum open to mentoring"],
    },
  ],
  contacts: [{ contactId: "c_alexvc0000", score: 2, reasons: ["Tagged Deeptech"] }],
};

const json = (body, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });

function open(session, match = () => MATCHES) {
  const fetch = vi.fn(async (url, init = {}) => {
    const [path, query] = url.replace("/api/portal/", "").split("?");
    if (path === "auth/session") return json(session);
    if (path === "bootstrap") return json(BOOTSTRAP);
    if (path === "match") return json(match(new URLSearchParams(query)));
    return json({ error: { code: "not_found", message: `No ${init.method} ${path}` } }, 404);
  });
  vi.stubGlobal("fetch", fetch);
  window.history.pushState({}, "", "/portal/match");
  render(<App />);
  return { fetch, user: userEvent.setup() };
}
const matchCalls = (fetch) =>
  fetch.mock.calls.map(([url]) => url).filter((url) => url.includes("/match"));

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("Match", () => {
  it("shows a member their own matches with the reasons", async () => {
    const { fetch, user } = open(MEMBER);
    const brothers = await screen.findByRole("region", { name: /Brothers/ });
    expect(matchCalls(fetch)).toEqual(["/api/portal/match"]);
    expect(screen.getByRole("combobox", { name: "Matches for" })).toHaveValue("p_patexample");

    const sam = within(brothers).getByRole("button", { name: /Sam Sample/ });
    expect(sam).toHaveTextContent("Gamma, Alum '21, Founder, Fake Health Co");
    expect(
      within(sam)
        .getAllByRole("listitem")
        .map((li) => li.textContent),
    ).toEqual(["Both in Healthcare", "Alum open to mentoring"]);

    const professionals = screen.getByRole("region", { name: /Professionals/ });
    const alex = within(professionals).getByRole("link", { name: /Alex Investor/ });
    expect(alex).toHaveAttribute("href", "/portal/professionals?q=Alex%20Investor");
    expect(alex).toHaveTextContent("Tagged Deeptech");

    await user.click(sam);
    expect(await screen.findByRole("dialog", { name: "Sam Sample" })).toBeInTheDocument();
  });

  it("has the brother password choose a person first", async () => {
    const { fetch, user } = open(READER, (query) => ({
      ...MATCHES,
      person: BOOTSTRAP.people.find((p) => p.id === query.get("personId")),
    }));
    const who = await screen.findByRole("combobox", { name: "Whose matches?" });
    expect(screen.getByText("Choose a brother to see who they should meet.")).toBeInTheDocument();
    expect(matchCalls(fetch)).toEqual([]);

    await user.selectOptions(who, "Lee Placeholder");
    expect(await screen.findByRole("region", { name: /Brothers/ })).toBeInTheDocument();
    expect(matchCalls(fetch)).toEqual(["/api/portal/match?personId=p_lee0000000"]);
  });

  it("says when there is nothing in common yet", async () => {
    open(MEMBER, () => ({ person: BOOTSTRAP.people[0], people: [], contacts: [] }));
    expect(await screen.findByText(/Nothing in common yet/)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Fill in your profile" })).toHaveAttribute(
      "href",
      "/portal/profile",
    );
  });
});
