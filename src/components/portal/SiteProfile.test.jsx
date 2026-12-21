import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import App from "../../App";

// The member's card on entcornell.com/brothers, on their Profile page, against a fake portal
// API. Every name and id here is made up: the repository is public.
const MEMBER = {
  authenticated: true,
  kind: "account",
  role: "member",
  status: "active",
  account: { id: "a_testaccount", name: "Pat Example", personId: "p_patexample" },
  person: null,
  expiresAt: null,
  features: { google: false, googleClientId: null },
};
const ME = {
  account: MEMBER.account,
  person: {
    id: "p_patexample",
    name: "Pat Example",
    status: "active",
    pledgeClass: "Xi",
    gradYear: 2027,
    majors: "Computer Science",
    hobbies: "Playing guitar",
    version: 3,
  },
};
const BOOTSTRAP = {
  people: [ME.person],
  ventures: [],
  contacts: [],
  interactions: [],
  competitions: [],
  resources: [],
  classes: [],
};

const json = (body, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

function open(routes) {
  const fetch = vi.fn(async (url, init = {}) => {
    const path = url.replace("/api/portal/", "").split("?")[0];
    const answer = routes[`${init.method ?? "GET"} ${path}`];
    if (answer === undefined) return json({ error: { code: "not_found" } }, 404);
    const result = typeof answer === "function" ? answer(init) : answer;
    return result instanceof Response ? result : json(result);
  });
  vi.stubGlobal("fetch", fetch);
  window.history.pushState({}, "", "/portal/profile");
  render(<App />);
  return { fetch, user: userEvent.setup() };
}
const calls = (fetch, key) =>
  fetch.mock.calls
    .filter(([url, init]) => `${init.method} ${url.replace("/api/portal/", "")}` === key)
    .map(([, init]) => ({ body: JSON.parse(init.body ?? "null"), headers: init.headers }));

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("Profile, the card on entcornell.com", () => {
  it("puts the member's card on entcornell.com only when they choose, and says what shows", async () => {
    const mine = { ...ME.person, email: "pat@example.com", showOnSite: false };
    const { user, fetch } = open({
      "GET auth/session": MEMBER,
      "GET bootstrap": BOOTSTRAP,
      "GET me": { ...ME, person: mine },
      "PATCH me/profile": (init) => ({
        person: { ...mine, ...JSON.parse(init.body), siteApproved: false, version: 4 },
      }),
    });
    const section = (
      await screen.findByRole("heading", { name: "Your card on entcornell.com" })
    ).closest("section");
    expect(within(section).getByText(/Off\. Nothing from your profile/)).toBeInTheDocument();
    const show = within(section).getByLabelText("Show my profile on entcornell.com");
    expect(show).not.toBeChecked();
    expect(show).toHaveAccessibleDescription(
      /name, photo, pledge class, graduation year, majors and minors, campus involvement and hobbies/,
    );
    // The preview: the card as the page shows it and the page it opens, the email only once
    // chosen.
    const preview = within(section).getByRole("figure", { name: "Preview of your card" });
    expect(within(preview).getByRole("heading", { name: "Pat Example" })).toBeInTheDocument();
    expect(preview.querySelector(".m-card .m-name")).toHaveTextContent("Pat Example");
    expect(within(preview).queryByRole("link", { name: "Contact" })).not.toBeInTheDocument();
    const save = within(section).getByRole("button", { name: "Save these choices" });
    expect(save).toBeDisabled();

    await user.click(show);
    await user.click(within(section).getByLabelText(/Show my email \(pat@example.com\)/));
    expect(within(preview).getByRole("link", { name: "Contact" })).toHaveAttribute(
      "href",
      "mailto:pat@example.com",
    );
    const focus = within(section).getByLabelText("Photo position");
    fireEvent.change(focus, { target: { value: "30" } });
    expect(preview.querySelector(".m-card img").style.objectPosition).toBe("center 30%");
    await user.click(save);
    // The message shows with the card, until the next choice.
    const done = "Your choices for entcornell.com are saved.";
    expect(await within(section).findByText(done)).toBeInTheDocument();
    fireEvent.change(focus, { target: { value: "31" } });
    expect(within(section).queryByText(done)).not.toBeInTheDocument();
    const [call] = calls(fetch, "PATCH me/profile");
    expect(call.body).toEqual({ showOnSite: true, showEmailOnSite: true, photoFocus: 30 });
    expect(call.headers["If-Match"]).toBe("3");
    // On the site as soon as it is saved: no admin has to look at it first.
    const saved = (
      await screen.findByRole("heading", { name: "Your card on entcornell.com" })
    ).closest("section");
    expect(within(saved).getByText("On entcornell.com/brothers now.")).toBeInTheDocument();
    expect(saved).not.toHaveTextContent(/approv|waiting|an admin first/i);
  });

  it("says when the card is on the site, checked by an admin or not", async () => {
    open({
      "GET auth/session": MEMBER,
      "GET bootstrap": BOOTSTRAP,
      "GET me": { ...ME, person: { ...ME.person, showOnSite: true, siteApproved: false } },
    });
    expect(await screen.findByText("On entcornell.com/brothers now.")).toBeInTheDocument();
  });

  it("points to Photo when there is none, and a new photo never takes the card off", async () => {
    const { user } = open({
      "GET auth/session": MEMBER,
      "GET bootstrap": BOOTSTRAP,
      "GET me": { ...ME, person: { ...ME.person, showOnSite: true, siteApproved: true } },
    });
    expect(await screen.findByText(/Add your headshot in Photo above/)).toBeInTheDocument();
    await user.upload(
      screen.getByLabelText("Add a photo"),
      new File(["webp"], "me.webp", { type: "image/webp" }),
    );
    expect(await screen.findByRole("button", { name: "Save photo" })).toBeInTheDocument();
    expect(screen.queryByText(/takes your card off|until an admin/)).not.toBeInTheDocument();
  });

  it("asks a member whose card is on the site to add the involvement and hobbies it lacks", async () => {
    open({
      "GET auth/session": MEMBER,
      "GET bootstrap": BOOTSTRAP,
      "GET me": {
        ...ME,
        person: { ...ME.person, hobbies: null, showOnSite: true },
      },
    });
    expect(
      await screen.findByText(
        "Add your campus involvement and hobbies with Edit profile, since a card without them looks empty.",
      ),
    ).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Edit profile" })).toBeInTheDocument();
  });

  it("asks only for what the card lacks, and only once it is on the site", async () => {
    // Pat has hobbies but no campus involvement.
    open({
      "GET auth/session": MEMBER,
      "GET bootstrap": BOOTSTRAP,
      "GET me": { ...ME, person: { ...ME.person, showOnSite: true } },
    });
    expect(
      await screen.findByText(
        "Add your campus involvement with Edit profile, since a card without it looks empty.",
      ),
    ).toBeInTheDocument();
    cleanup();
    open({
      "GET auth/session": MEMBER,
      "GET bootstrap": BOOTSTRAP,
      "GET me": { ...ME, person: { ...ME.person, showOnSite: false } },
    });
    expect(await screen.findByText(/Off\. Nothing from your profile/)).toBeInTheDocument();
    expect(screen.queryByText(/looks empty/)).not.toBeInTheDocument();
  });

  it("says a card turned on doesn't show for alumni, and why", async () => {
    open({
      "GET auth/session": MEMBER,
      "GET bootstrap": BOOTSTRAP,
      "GET me": {
        ...ME,
        person: { ...ME.person, status: "alumni", showOnSite: true, siteApproved: true },
      },
    });
    expect(
      await screen.findByText(
        "Turned on, but not shown while your profile is hidden or you are alumni.",
      ),
    ).toBeInTheDocument();
    expect(screen.queryByText("On entcornell.com/brothers now.")).not.toBeInTheDocument();
    expect(screen.getByText(/Alumni don't show on the Brothers page/)).toBeInTheDocument();
  });
});
