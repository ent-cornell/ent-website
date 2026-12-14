import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import App from "../../App";

// A fake portal API. Every name and link here is made up: the repository is public.
const SESSION = {
  authenticated: true,
  role: "member",
  status: "active",
  account: { id: "a_testaccount", personId: null, role: "member", status: "active" },
  person: null,
  expiresAt: null,
  features: { google: false, googleClientId: null },
};
const MEMBER = { ...SESSION, kind: "account" };
const READER = { ...SESSION, kind: "password", role: "reader", account: null };
const resource = (id, title, category, extra = {}) => ({
  id,
  title,
  category,
  version: 1,
  ...extra,
});
const RESOURCES = [
  resource("r_deckguide0", "Deck guide", "pitching", {
    url: "https://www.example.com/deck",
    description: "How to build a ten slide deck.",
    tags: ["decks", "seed"],
  }),
  resource("r_safenotes0", "SAFE notes explained", "fundraising", { tags: ["seed"] }),
  resource("r_nmeweek100", "NME week one", "nme", { pinned: true }),
  resource("r_pitchclin", "Pitch clinic notes", "pitching", { pinned: true, tags: ["decks"] }),
];
const bootstrap = (resources) => ({
  people: [],
  ventures: [],
  contacts: [],
  interactions: [],
  competitions: [],
  resources,
  classes: [],
});

const json = (body, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

function mockApi(routes) {
  const fetch = vi.fn(async (url, init = {}) => {
    const path = url.replace("/api/portal/", "").split("?")[0];
    const answer = routes[`${init.method ?? "GET"} ${path}`];
    if (answer === undefined) return json({ error: { code: "not_found", message: "No." } }, 404);
    const result = typeof answer === "function" ? answer(init) : answer;
    return result instanceof Response ? result : json(result);
  });
  vi.stubGlobal("fetch", fetch);
  return fetch;
}

function openResources(session, routes = {}) {
  const fetch = mockApi({
    "GET auth/session": session,
    "GET bootstrap": bootstrap(RESOURCES),
    ...routes,
  });
  window.history.pushState({}, "", "/portal/resources");
  render(<App />);
  return { fetch, user: userEvent.setup() };
}

const headings = () =>
  screen.getAllByRole("heading", { level: 2 }).map((h) => h.firstChild.textContent.trim());

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("Resources", () => {
  it("groups by category in the schema's order, pinned ones first", async () => {
    openResources(READER);
    await screen.findByText("4 resources");
    expect(headings()).toEqual(["NME curriculum", "Pitching and decks", "Fundraising"]);
    const pitching = screen.getByRole("heading", { name: /Pitching and decks/ }).parentElement;
    const titles = within(pitching).getAllByRole("heading", { level: 3 });
    expect(titles.map((t) => t.textContent)).toEqual(["Pitch clinic notes", "Deck guide"]);
    expect(screen.getByRole("link", { name: "Deck guide" })).toHaveAttribute(
      "href",
      "https://www.example.com/deck",
    );
    expect(screen.getByText("example.com")).toBeInTheDocument();
  });

  it("groups by tag, with untagged ones last", async () => {
    const { user } = openResources(READER);
    await user.click(await screen.findByRole("button", { name: "Tag" }));
    expect(headings()).toEqual(["decks", "seed", "No tags"]);
  });

  it("searches titles, descriptions, tags and categories", async () => {
    const { user } = openResources(READER);
    await user.type(await screen.findByLabelText("Search resources"), "ten slide");
    expect(screen.getByText("1 resource")).toBeInTheDocument();
    expect(screen.getByText("Deck guide")).toBeInTheDocument();
    await user.clear(screen.getByLabelText("Search resources"));
    await user.type(screen.getByLabelText("Search resources"), "fundraising");
    expect(screen.getByText("SAFE notes explained")).toBeInTheDocument();
    await user.type(screen.getByLabelText("Search resources"), " nothing");
    expect(screen.getByText("Nothing matches that search.")).toBeInTheDocument();
  });

  it("asks the brother password to sign in with Google before adding", async () => {
    openResources(READER);
    expect(await screen.findByText("Sign in with Google to add a resource.")).toBeVisible();
    expect(screen.queryByRole("button", { name: "Add" })).toBeNull();
  });

  it("lets a member add a resource and shows it after a reload", async () => {
    const added = resource("r_newone0000", "Cap table template", "templates", {
      tags: ["equity"],
    });
    let resources = RESOURCES;
    const { fetch, user } = openResources(MEMBER, {
      "GET bootstrap": () => json(bootstrap(resources)),
      "POST resources": () => {
        resources = [...RESOURCES, added];
        return json({ item: added }, 201);
      },
    });
    await user.click(await screen.findByRole("button", { name: "Add" }));
    await user.type(screen.getByLabelText("Title"), "Cap table template");
    await user.type(screen.getByLabelText("Link"), "https://www.example.com/cap");
    await user.selectOptions(screen.getByLabelText("Category"), "templates");
    await user.type(screen.getByLabelText("Tags"), "equity, Equity , seed");
    await user.click(screen.getByLabelText("Pin it to the top"));
    await user.click(screen.getByRole("button", { name: "Add" }));

    const post = fetch.mock.calls.find(([, init]) => init.method === "POST");
    expect(post[0]).toBe("/api/portal/resources");
    expect(JSON.parse(post[1].body)).toEqual({
      title: "Cap table template",
      url: "https://www.example.com/cap",
      category: "templates",
      tags: ["equity", "seed"],
      pinned: true,
    });
    expect(await screen.findByText("Added Cap table template.")).toBeInTheDocument();
    await waitFor(() => expect(screen.getByText("5 resources")).toBeInTheDocument());
    expect(screen.queryByLabelText("Title")).toBeNull();
  });

  it("shows what the API says is wrong with a field", async () => {
    const { user } = openResources(MEMBER, {
      "POST resources": json(
        {
          error: { code: "invalid", message: "Check the resource.", fields: { url: "not a link" } },
        },
        400,
      ),
    });
    await user.click(await screen.findByRole("button", { name: "Add" }));
    await user.type(screen.getByLabelText("Title"), "Broken link");
    await user.selectOptions(screen.getByLabelText("Category"), "other");
    await user.click(screen.getByRole("button", { name: "Add" }));
    expect(await screen.findByText("not a link")).toBeInTheDocument();
    expect(screen.getByRole("alert")).toHaveTextContent("Check the resource.");
  });
});
