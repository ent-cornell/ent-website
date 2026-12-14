import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import App from "../../App";
import { pastEboards } from "./historyData";
import { directoryFrom, semesterRank } from "./people";
import { PortalProvider, usePortal } from "./PortalContext";

// A fake portal API. Every name and id here is made up: the repository is public.
const CLIENT_ID = "test-client.apps.googleusercontent.com";
const SIGNED_OUT = {
  authenticated: false,
  kind: null,
  role: null,
  status: null,
  account: null,
  person: null,
  expiresAt: null,
  features: { google: true, googleClientId: CLIENT_ID },
};
const READER = {
  ...SIGNED_OUT,
  authenticated: true,
  kind: "password",
  role: "reader",
  status: "active",
};
const ADMIN = { ...READER, kind: "admin", role: "admin" };
const account = (status, extra = {}) => ({
  id: "a_testaccount",
  name: "Pat Example",
  email: "pat@example.com",
  personId: status === "active" ? "p_patexample" : null,
  role: "member",
  status,
  requestNote: null,
  ...extra,
});
const MEMBER = {
  ...SIGNED_OUT,
  authenticated: true,
  kind: "account",
  role: "member",
  status: "active",
  account: account("active"),
};
const PENDING = { ...MEMBER, status: "pending", account: account("pending") };
const person = (id, name, extra = {}) => ({ id, name, status: "active", version: 1, ...extra });
// The first name on the newest past e-board, so History has someone to link.
const PRESIDENT = pastEboards[0].positions[0].people[0];
const BOOTSTRAP = {
  people: [
    person("p_patexample", "Pat Example", {
      gradYear: 2027,
      pledgeClass: "Xi",
      majors: "Computer Science",
      hobbies: "Playing guitar",
      interests: ["Chess", "Climbing", "Origami"],
      industries: ["Fintech"],
      positions: [{ title: "VP Testing", term: "Fall 2026" }],
      linkedin: "https://www.linkedin.com/in/made-up-pat",
    }),
    person("p_samexample", "Sam Sample", {
      status: "alumni",
      gradYear: 2024,
      pledgeClass: "Nu",
      majors: "Hotel Administration",
      interests: ["Chess", "Climbing", "Golf"],
      positions: [{ title: "President", term: "Spring 2026" }],
    }),
    person("p_leeexample", "Lee Placeholder", { status: "new_member", pledgeClass: "Omicron" }),
    person("p_president0", PRESIDENT, { gradYear: 2027 }),
  ],
  ventures: [{ id: "v_madeupco00", name: "Made Up Co", founderIds: ["p_patexample"] }],
  contacts: [{ id: "c_judgeexam1", name: "Alex Judge" }],
  interactions: [],
  competitions: [
    {
      id: "pc_spring2026",
      name: "Spring 2026 Pitch Comp",
      date: "2026-04-18",
      semester: "Spring 2026",
      judgeIds: ["c_judgeexam1"],
      judgeNames: "Jo Madeup",
      placements: [
        { place: "1st", ventureId: "v_madeupco00", personIds: ["p_patexample"], prize: "$500" },
      ],
    },
    { id: "pc_fall202600", name: "Winter Showcase", date: "2026-11-20", placements: [] },
  ],
  resources: [],
  classes: [{ id: "k_xi00000000", name: "Xi", semester: "Fall 2025" }],
};

const json = (body, status = 200, headers = {}) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json", ...headers },
  });
const fail = (status, code, message, headers) =>
  json({ error: { code, message } }, status, headers);

/** Answers "METHOD path" from `routes`: a body, a Response, or a function of the request. */
function mockApi(routes) {
  const fetch = vi.fn(async (url, init = {}) => {
    const path = url.replace("/api/portal/", "").split("?")[0];
    const answer = routes[`${init.method ?? "GET"} ${path}`];
    if (answer === undefined) return fail(404, "not_found", "Not found.");
    const result = typeof answer === "function" ? answer(init) : answer;
    return result instanceof Response ? result : json(result);
  });
  vi.stubGlobal("fetch", fetch);
  return fetch;
}
const sent = (fetch, key) => {
  const call = fetch.mock.calls.find(
    ([url, init]) => `${init.method} ${url.replace("/api/portal/", "")}`.split("?")[0] === key,
  );
  return call && { body: call[1].body ? JSON.parse(call[1].body) : undefined, init: call[1] };
};

// Google's script, with a button that signs in as soon as it is clicked.
function mockGoogle() {
  let callback;
  const id = {
    initialize: vi.fn((config) => {
      callback = config.callback;
    }),
    renderButton: vi.fn((element) => {
      const button = document.createElement("button");
      button.type = "button";
      button.textContent = "Sign in with Google";
      button.onclick = () => callback({ credential: "google-id-token" });
      element.append(button);
    }),
  };
  window.google = { accounts: { id } };
  return id;
}

function open(path, routes) {
  const fetch = mockApi({ "GET bootstrap": BOOTSTRAP, ...routes });
  window.history.pushState({}, "", path);
  render(<App />);
  return { fetch, user: userEvent.setup() };
}
const openSignedIn = (path) => open(path, { "GET auth/session": READER }).user;

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  delete window.google;
});

describe("Portal pages", () => {
  it("keeps the current page's tab in view in the nav", async () => {
    const scrolled = vi.spyOn(Element.prototype, "scrollIntoView");
    openSignedIn("/portal/account");
    expect(await screen.findByRole("heading", { level: 1, name: "Account" })).toBeInTheDocument();
    const nav = screen.getByRole("navigation", { name: "Portal" });
    const tab = within(nav).getByRole("link", { name: "Account" });
    await waitFor(() => expect(scrolled.mock.contexts).toContain(tab));
    const call = scrolled.mock.calls[scrolled.mock.contexts.indexOf(tab)];
    expect(call[0]).toEqual({ inline: "center", block: "nearest" });
  });

  it("says a portal page doesn't exist, inside the portal", async () => {
    openSignedIn("/portal/nope");
    expect(
      await screen.findByRole("heading", { level: 1, name: "Page not found" }),
    ).toBeInTheDocument();
    expect(screen.getByRole("navigation", { name: "Portal" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Member Directory" })).toHaveAttribute(
      "href",
      "/portal",
    );
  });
});

describe("Portal gate", () => {
  it("shows nobody until the password is right", async () => {
    const { user, fetch } = open("/portal", {
      "GET auth/session": SIGNED_OUT,
      "POST auth/login": fail(401, "bad_password", "That password isn't right."),
    });
    await user.type(await screen.findByLabelText("Password"), "wrong");
    await user.click(screen.getByRole("button", { name: "Sign in" }));
    expect(await screen.findByText(/not the password/i)).toBeInTheDocument();
    expect(screen.queryByText("Member Directory")).not.toBeInTheDocument();
    expect(sent(fetch, "GET bootstrap")).toBeUndefined();
  });

  it("opens to readers with the brother password and keeps nothing in storage", async () => {
    const { user, fetch } = open("/portal", {
      "GET auth/session": SIGNED_OUT,
      "POST auth/login": READER,
    });
    await user.type(await screen.findByLabelText("Password"), "made-up password");
    await user.click(screen.getByRole("button", { name: "Sign in" }));
    expect(await screen.findByText("Member Directory")).toBeInTheDocument();
    const login = sent(fetch, "POST auth/login");
    expect(login.body).toEqual({ password: "made-up password" });
    expect(login.init.headers["X-ENT-Portal"]).toBe("1");
    expect(localStorage).toHaveLength(0);
    expect(sessionStorage).toHaveLength(0);
    const nav = screen.getByRole("navigation", { name: "Portal" });
    for (const page of ["Ventures", "Professionals", "Lineage", "Match", "Resources", "Account"]) {
      expect(within(nav).getByRole("link", { name: page })).toBeInTheDocument();
    }
    expect(within(nav).queryByRole("link", { name: "Admin" })).not.toBeInTheDocument();
  });

  it("signs a member in with Google", async () => {
    const google = mockGoogle();
    const { user, fetch } = open("/portal", {
      "GET auth/session": SIGNED_OUT,
      "POST auth/google": { ...MEMBER, decision: "roster" },
    });
    await user.click(await screen.findByRole("button", { name: "Sign in with Google" }));
    expect(await screen.findByText("Member Directory")).toBeInTheDocument();
    expect(google.initialize).toHaveBeenCalledWith(
      expect.objectContaining({ client_id: CLIENT_ID }),
    );
    expect(sent(fetch, "POST auth/google").body).toEqual({ credential: "google-id-token" });
  });

  it("loads Google's script once, when the button is needed", async () => {
    mockApi({ "GET auth/session": SIGNED_OUT });
    window.history.pushState({}, "", "/portal");
    render(<App />);
    await screen.findByLabelText("Password");
    const scripts = () =>
      document.querySelectorAll('script[src="https://accounts.google.com/gsi/client"]');
    await waitFor(() => expect(scripts()).toHaveLength(1));
    mockGoogle();
    scripts()[0].dispatchEvent(new Event("load"));
    expect(await screen.findByRole("button", { name: "Sign in with Google" })).toBeInTheDocument();
  });

  it("carries an invite link into the Google sign-in", async () => {
    mockGoogle();
    const { user, fetch } = open("/portal/join#invite=made-up-token", {
      "GET auth/session": SIGNED_OUT,
      "POST auth/invite": { valid: true, reason: null, label: "Xi class", pledgeClass: "Xi" },
      "POST auth/google": { ...MEMBER, decision: "invite" },
    });
    expect(await screen.findByText(/you're invited: xi class/i)).toBeInTheDocument();
    expect(sent(fetch, "POST auth/invite").body).toEqual({ token: "made-up-token" });
    await user.click(screen.getByRole("button", { name: "Sign in with Google" }));
    expect(await screen.findByText("Member Directory")).toBeInTheDocument();
    expect(sent(fetch, "POST auth/google").body).toEqual({
      credential: "google-id-token",
      invite: "made-up-token",
    });
    expect(sessionStorage).toHaveLength(0);
  });

  it("takes an invite's token out of the address before any API call", async () => {
    const seen = [];
    const { fetch } = open("/portal/join?invite=made-up-token", {
      "GET auth/session": SIGNED_OUT,
      "POST auth/invite": () => {
        seen.push(window.location.href);
        return { valid: true, reason: null, label: "Xi class", pledgeClass: "Xi" };
      },
    });
    expect(await screen.findByText(/you're invited/i)).toBeInTheDocument();
    for (const [url, init] of fetch.mock.calls) {
      expect(url).not.toContain("made-up-token");
      expect(init.referrerPolicy).toBe("strict-origin");
    }
    expect(seen.length).toBeGreaterThan(0);
    for (const href of seen) expect(href).not.toContain("made-up-token");
    expect(window.location.href).not.toContain("made-up-token");
  });

  it("says when an invite link no longer works, and forgets it", async () => {
    open("/portal?invite=old-token", {
      "GET auth/session": SIGNED_OUT,
      "POST auth/invite": { valid: false, reason: "expired", label: null, pledgeClass: null },
    });
    expect(await screen.findByText(/invite link has expired/i)).toBeInTheDocument();
    expect(window.location.search).toBe("");
    expect(sessionStorage).toHaveLength(0);
  });

  it("keeps an invite for a brother reading with the password", async () => {
    mockGoogle();
    const { user, fetch } = open("/portal/join#invite=made-up-token", {
      "GET auth/session": READER,
      "POST auth/invite": { valid: true, reason: null, label: "Xi class", pledgeClass: "Xi" },
      "POST auth/google": { ...MEMBER, decision: "invite" },
    });
    expect(await screen.findByText("Member Directory")).toBeInTheDocument();
    expect(window.location.pathname).toBe("/portal");
    expect(await screen.findByText(/you're invited: xi class/i)).toBeInTheDocument();
    await user.click(await screen.findByRole("button", { name: "Sign in with Google" }));
    await waitFor(() =>
      expect(sent(fetch, "POST auth/google").body).toEqual({
        credential: "google-id-token",
        invite: "made-up-token",
      }),
    );
    await waitFor(() => expect(screen.queryByText(/you're invited/i)).not.toBeInTheDocument());
    expect(sessionStorage).toHaveLength(0);
  });

  it("sends a kept invite with the Google sign-in on the reader's Account page", async () => {
    mockGoogle();
    const { user, fetch } = open("/portal/join#invite=made-up-token", {
      "GET auth/session": READER,
      "POST auth/invite": { valid: true, reason: null, label: "Xi class", pledgeClass: "Xi" },
      "POST auth/google": { ...MEMBER, decision: "invite" },
    });
    expect(await screen.findByText("Member Directory")).toBeInTheDocument();
    const nav = screen.getByRole("navigation", { name: "Portal" });
    await user.click(within(nav).getByRole("link", { name: "Account" }));
    expect(await screen.findByText(/reading with the brother password/i)).toBeInTheDocument();
    expect(await screen.findAllByText(/you're invited: xi class/i)).toHaveLength(1);
    const buttons = await screen.findAllByRole("button", { name: "Sign in with Google" });
    expect(buttons).toHaveLength(1);
    await user.click(buttons[0]);
    await waitFor(() =>
      expect(sent(fetch, "POST auth/google").body).toEqual({
        credential: "google-id-token",
        invite: "made-up-token",
      }),
    );
  });

  it("lets a pending account say who it is, then sign out", async () => {
    const { user, fetch } = open("/portal", {
      "GET auth/session": PENDING,
      "PATCH me/request": { account: account("pending", { requestNote: "Pat, Xi class" }) },
      "POST auth/logout": SIGNED_OUT,
    });
    expect(await screen.findByRole("heading", { name: "Almost in" })).toBeInTheDocument();
    expect(screen.getByText(/signed in as pat@example.com/i)).toBeInTheDocument();
    await user.type(screen.getByLabelText("Tell the admins who you are"), "Pat, Xi class");
    await user.click(screen.getByRole("button", { name: "Send" }));
    expect(await screen.findByText(/an admin will see it/i)).toBeInTheDocument();
    expect(sent(fetch, "PATCH me/request").body).toEqual({ note: "Pat, Xi class" });
    expect(sent(fetch, "GET bootstrap")).toBeUndefined();
    await user.click(screen.getByRole("button", { name: "Sign out" }));
    expect(await screen.findByLabelText("Password")).toBeInTheDocument();
  });

  it("leads a pending account with a code, which lets it in once one works", async () => {
    const wrong = "That code doesn't work. Check it with whoever sent it.";
    const { user, fetch } = open("/portal", {
      "GET auth/session": PENDING,
      "POST auth/code": (init) =>
        JSON.parse(init.body).code === "7kq2 m9xd"
          ? json({ ...MEMBER, decision: "invite" })
          : fail(400, "invalid", wrong),
    });
    const field = await screen.findByLabelText(
      "Have a code from the chapter? Type it to get in now",
    );
    // The note to the admins stays, after the code, as the other way in.
    const note = screen.getByLabelText("Tell the admins who you are");
    expect(field.compareDocumentPosition(note) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(screen.getByText(/An admin can approve your account instead/)).toBeInTheDocument();
    await user.type(field, "0000-0000");
    await user.click(screen.getByRole("button", { name: "Get in" }));
    expect(await screen.findByText(wrong)).toBeInTheDocument();
    expect(sent(fetch, "GET bootstrap")).toBeUndefined();
    await user.clear(field);
    await user.type(field, "7kq2 m9xd");
    await user.click(screen.getByRole("button", { name: "Get in" }));
    expect(await screen.findByText("Member Directory")).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "Almost in" })).not.toBeInTheDocument();
  });

  it("turns a disabled account away", async () => {
    mockGoogle();
    const { user } = open("/portal", {
      "GET auth/session": SIGNED_OUT,
      "POST auth/google": fail(
        403,
        "account_disabled",
        "This account is disabled. Ask the exec board.",
      ),
    });
    await user.click(await screen.findByRole("button", { name: "Sign in with Google" }));
    expect(await screen.findByText(/this account is disabled/i)).toBeInTheDocument();
    expect(screen.queryByText("Member Directory")).not.toBeInTheDocument();
  });

  it("waits after too many tries", async () => {
    const { user } = open("/portal", {
      "GET auth/session": SIGNED_OUT,
      "POST auth/login": fail(429, "rate_limited", "Too many tries.", { "Retry-After": "120" }),
    });
    await user.type(await screen.findByLabelText("Password"), "guess");
    await user.click(screen.getByRole("button", { name: "Sign in" }));
    expect(await screen.findByText("Too many tries. Try again in 2 minutes.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Sign in" })).toBeDisabled();
  });

  it("goes back to sign-in when the session has ended", async () => {
    open("/portal", {
      "GET auth/session": READER,
      "GET bootstrap": fail(401, "unauthenticated", "Sign in to continue."),
    });
    expect(await screen.findByText("Your session ended. Sign in again.")).toBeInTheDocument();
    expect(screen.getByLabelText("Password")).toBeInTheDocument();
  });

  it("signs out from the account page", async () => {
    const { user, fetch } = open("/portal/account", {
      "GET auth/session": READER,
      "POST auth/logout": SIGNED_OUT,
    });
    await user.click(await screen.findByRole("button", { name: "Sign out" }));
    expect(await screen.findByLabelText("Password")).toBeInTheDocument();
    expect(sent(fetch, "POST auth/logout")).toBeDefined();
  });

  it("shows the admin page to admins only", async () => {
    open("/portal/admin", { "GET auth/session": READER });
    expect(await screen.findByText("Only admins can open this page.")).toBeInTheDocument();
  });

  it("opens the admin page for an admin", async () => {
    open("/portal/admin", { "GET auth/session": ADMIN });
    const nav = await screen.findByRole("navigation", { name: "Portal" });
    expect(within(nav).getByRole("link", { name: "Admin" })).toBeInTheDocument();
    expect(await screen.findByRole("heading", { level: 1, name: "Admin" })).toBeInTheDocument();
  });
});

describe("usePortal", () => {
  function Probe() {
    const { canWrite, isAdmin, me, openPerson } = usePortal();
    return (
      <>
        <p>{`write ${canWrite}, admin ${isAdmin}, me ${me?.name ?? "none"}`}</p>
        <button type="button" onClick={() => openPerson("p_patexample")}>
          Open
        </button>
      </>
    );
  }

  it("tells the pages who is signed in and opens people from the API", async () => {
    mockApi({ "GET auth/session": MEMBER, "GET bootstrap": BOOTSTRAP });
    render(
      <PortalProvider>
        <Probe />
      </PortalProvider>,
    );
    expect(await screen.findByText("write true, admin false, me Pat Example")).toBeInTheDocument();
    await userEvent.setup().click(screen.getByRole("button", { name: "Open" }));
    const dialog = await screen.findByRole("dialog", { name: "Pat Example" });
    expect(within(dialog).getByText("Made Up Co")).toBeInTheDocument();
    expect(within(dialog).getByRole("button", { name: /Sam Sample/ })).toBeInTheDocument();
    // A record without an email (as the brother password gets them) has no email button.
    expect(within(dialog).queryByRole("link", { name: /email/i })).not.toBeInTheDocument();
  });

  it("lets an admin delete a person from their profile, after saying what it does", async () => {
    let people = BOOTSTRAP.people;
    const fetch = mockApi({
      "GET auth/session": ADMIN,
      "GET bootstrap": () => ({ ...BOOTSTRAP, people }),
      "DELETE people/p_samexample": () => {
        people = people.filter((p) => p.id !== "p_samexample");
        return { ok: true };
      },
    });
    const user = userEvent.setup();
    render(
      <PortalProvider>
        <Probe />
      </PortalProvider>,
    );
    await screen.findByText("write true, admin true, me none");
    await user.click(screen.getByRole("button", { name: "Open" }));
    const dialog = await screen.findByRole("dialog", { name: "Pat Example" });
    await user.click(within(dialog).getByRole("button", { name: /Sam Sample/ }));
    await within(dialog).findByRole("heading", { name: "Sam Sample" });
    await user.click(within(dialog).getByRole("button", { name: "Delete" }));
    const question = within(dialog).getByRole("group", {
      name: "Delete Sam Sample? An admin can restore it from Admin, Deleted.",
    });
    expect(question).toHaveAccessibleDescription(
      /No brother sees the profile.*account linked to it stays active.*disable the account in Admin, Accounts/,
    );
    await user.click(within(question).getByRole("button", { name: "Yes, delete" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(sent(fetch, "DELETE people/p_samexample").init.headers["X-ENT-Portal"]).toBe("1");
  });

  it("shows no Delete on a profile to members", async () => {
    mockApi({ "GET auth/session": MEMBER, "GET bootstrap": BOOTSTRAP });
    render(
      <PortalProvider>
        <Probe />
      </PortalProvider>,
    );
    await screen.findByText("write true, admin false, me Pat Example");
    await userEvent.setup().click(screen.getByRole("button", { name: "Open" }));
    const dialog = await screen.findByRole("dialog", { name: "Pat Example" });
    expect(within(dialog).queryByRole("button", { name: "Delete" })).not.toBeInTheDocument();
  });

  it("only reads with the brother password", async () => {
    mockApi({ "GET auth/session": READER, "GET bootstrap": BOOTSTRAP });
    render(
      <PortalProvider>
        <Probe />
      </PortalProvider>,
    );
    expect(await screen.findByText("write false, admin false, me none")).toBeInTheDocument();
  });
});

describe("Directory", () => {
  const directory = directoryFrom(BOOTSTRAP);
  const named = (name) => directory.people.find((p) => p.name === name);

  it("builds everyone from the API, with grouped majors and interests", () => {
    expect(directory.people.map((p) => p.name)).toEqual(
      [...BOOTSTRAP.people.map((p) => p.name)].sort((a, b) => a.localeCompare(b)),
    );
    const pat = named("Pat Example");
    expect(pat.fields).toEqual(["Computer Science & Data"]);
    // Guitar from the hobbies, chess and climbing from the tags, and a tag no group knows.
    expect(pat.interests).toEqual(
      expect.arrayContaining(["Music", "Games & Trivia", "Hiking & Outdoors", "Origami"]),
    );
    expect(pat.ventures).toEqual(["Made Up Co"]);
    // A position in the newest term is a role; an older one is only an e-board.
    expect(pat.role).toBe("VP Testing");
    expect(named("Sam Sample").role).toBeUndefined();
    expect(named("Sam Sample").eboards).toEqual(["Spring 2026"]);
    expect(named(PRESIDENT).eboards).toContain(pastEboards[0].semester);
    expect(named("Sam Sample").isAlum).toBe(true);
  });

  it("combines the search with the filters, ignoring case and accents", () => {
    expect(directory.find("FINTECH", {}).map((p) => p.name)).toEqual(["Pat Example"]);
    expect(directory.find("chess", { status: "Alumni" }).map((p) => p.name)).toEqual([
      "Sam Sample",
    ]);
    expect(directory.find("pàt", {}).map((p) => p.name)).toEqual(["Pat Example"]);
    const ids = directory.filters.map((f) => f.id);
    expect(ids).toEqual(expect.arrayContaining(["status", "industry", "pledgeClass"]));
    expect(ids).not.toContain("location");
  });

  it("orders classes the Greek way and puts unknown years last", () => {
    const byClass = directory.sorts.find((s) => s.id === "class").sections(directory.people);
    expect(byClass.map((s) => s.title)).toEqual([
      "Nu Class",
      "Xi Class",
      "Omicron Class",
      "Class not recorded",
    ]);
    const byYear = directory.sorts.find((s) => s.id === "year").sections(directory.people);
    expect(byYear.at(-1).title).toBe("Year not recorded");
    expect(semesterRank("Fall 2026")).toBeGreaterThan(semesterRank("Spring 2026"));
  });

  it("filters from the page, clears, and opens a profile", async () => {
    const { user } = open("/portal", { "GET auth/session": MEMBER });
    expect(await screen.findByText("4 members")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Filter" }));
    await user.selectOptions(screen.getByLabelText("Status"), "Alumni");
    expect(screen.getByText("1 member")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Clear" }));
    expect(screen.getByText("4 members")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: /Pat Example/ }));
    const profile = await screen.findByRole("dialog", { name: "Pat Example" });
    expect(within(profile).getByText("Fintech")).toBeInTheDocument();
    expect(within(profile).getByRole("link", { name: "LinkedIn" })).toHaveAttribute(
      "href",
      "https://www.linkedin.com/in/made-up-pat",
    );
  });
});

describe("History", () => {
  it("links e-board names that are in the directory", async () => {
    const user = openSignedIn("/portal/history");
    await user.click((await screen.findAllByRole("button", { name: PRESIDENT }))[0]);
    expect(await screen.findByRole("dialog", { name: PRESIDENT })).toBeInTheDocument();
  });

  it("shows pitch comps and pledge classes from the API, newest first", async () => {
    const user = openSignedIn("/portal/history");
    const comps = within(await screen.findByRole("region", { name: "Pitch Comps" }));
    const titles = comps.getAllByText(/Winter Showcase|Spring 2026 Pitch Comp/);
    expect(titles.map((t) => t.textContent)).toEqual([
      expect.stringMatching(/^Winter Showcase/),
      "Spring 2026 Pitch Comp",
    ]);
    expect(comps.getByText("Fall 2026")).toBeInTheDocument();
    expect(comps.getByText("Alex Judge, Jo Madeup")).toBeInTheDocument();
    expect(comps.getByText("Made Up Co")).toBeInTheDocument();
    expect(comps.getByText(/Results haven't been added yet/)).toBeInTheDocument();
    await user.click(comps.getByText("Spring 2026 Pitch Comp"));
    await user.click(comps.getByRole("button", { name: "Pat Example" }));
    expect(await screen.findByRole("dialog", { name: "Pat Example" })).toBeInTheDocument();

    const classes = within(screen.getByRole("region", { name: "Pledge Classes" }));
    expect(classes.getAllByText(/ Class$/).map((t) => t.textContent)).toEqual([
      "Omicron Class",
      "Xi Class Fall 2025",
      "Nu Class",
    ]);
  });
});

describe("Connections", () => {
  it("lists a topic's people and opens them", async () => {
    const user = openSignedIn("/portal/connections");
    await user.click(await screen.findByRole("button", { name: "Ventures" }));
    await user.click(screen.getByRole("button", { name: /^Made Up Co/ }));
    await user.click(screen.getByRole("button", { name: "Pat Example" }));
    expect(await screen.findByRole("dialog", { name: "Pat Example" })).toBeInTheDocument();
  });
});

describe("Account", () => {
  const ME = {
    account: account("active"),
    person: {
      ...BOOTSTRAP.people[0],
      version: 3,
      currentCompany: "Made Up Corp",
      enrichedFields: ["currentCompany"],
    },
  };
  const calls = (fetch, key) =>
    fetch.mock.calls
      .filter(([url, init]) => `${init.method} ${url.replace("/api/portal/", "")}` === key)
      .map(([, init]) => ({ body: JSON.parse(init.body ?? "null"), headers: init.headers }));

  it("asks a member to confirm what enrichment filled in", async () => {
    const reviewed = { ...ME.person, version: 4, enrichedFields: [] };
    const { user, fetch } = open("/portal/account", {
      "GET auth/session": MEMBER,
      "GET me": ME,
      "POST me/review": { person: reviewed },
    });
    expect(await screen.findByText(/from public sources: Current company/)).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "It all looks right" }));
    expect(await screen.findByText("Thanks. Your profile is confirmed.")).toBeInTheDocument();
    expect(calls(fetch, "POST me/review")).toHaveLength(1);
    expect(screen.queryByText(/from public sources/)).not.toBeInTheDocument();
  });

  it("sends only what changed, with the version, and saves again after a conflict", async () => {
    let tries = 0;
    const { user, fetch } = open("/portal/account", {
      "GET auth/session": MEMBER,
      "GET me": () => ({ ...ME, person: { ...ME.person, version: tries ? 5 : 3 } }),
      "PATCH me/profile": (init) =>
        tries++ === 0
          ? fail(409, "version_conflict", "This changed meanwhile.")
          : { person: { ...ME.person, ...JSON.parse(init.body), version: 6 } },
    });
    await user.click(await screen.findByRole("button", { name: "Edit profile" }));
    expect(screen.getByLabelText("Current company")).toHaveAccessibleDescription(
      "Filled in from public sources. Check it.",
    );
    await user.type(screen.getByLabelText("Current city"), "Ithaca");
    await user.clear(screen.getByLabelText("Industries"));
    await user.type(screen.getByLabelText("Industries"), "Fintech, AI, ");
    await user.click(screen.getByLabelText("Mentoring"));
    await user.click(screen.getByRole("button", { name: "Save changes" }));
    expect(await screen.findByText(/changed somewhere else/)).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Save changes" }));
    expect(await screen.findByText("Saved.")).toBeInTheDocument();

    const [first, second] = calls(fetch, "PATCH me/profile");
    expect(first.body).toEqual({
      location: "Ithaca",
      industries: ["Fintech", "AI"],
      openTo: ["mentoring"],
    });
    expect(first.headers["If-Match"]).toBe("3");
    expect(second.headers["If-Match"]).toBe("5");
  });

  it("shows the API's problem next to its field, as a sentence, and goes to it", async () => {
    const { user } = open("/portal/account", {
      "GET auth/session": MEMBER,
      "GET me": ME,
      "PATCH me/profile": json(
        {
          error: {
            code: "invalid",
            message: "Check the form.",
            fields: { website: "must be an http(s) link" },
          },
        },
        400,
      ),
    });
    await user.click(await screen.findByRole("button", { name: "Edit profile" }));
    await user.type(screen.getByLabelText("Website"), "not a link");
    await user.click(screen.getByRole("button", { name: "Save changes" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Check the form.");
    const website = screen.getByLabelText("Website");
    expect(website).toHaveAccessibleDescription("Use a link that starts with https://.");
    await waitFor(() => expect(website).toHaveFocus());
  });

  it("asks for a name before saving, at the name field", async () => {
    const { user, fetch } = open("/portal/account", {
      "GET auth/session": MEMBER,
      "GET me": ME,
    });
    await user.click(await screen.findByRole("button", { name: "Edit profile" }));
    const name = screen.getByLabelText("Full name");
    await user.clear(name);
    await user.click(screen.getByRole("button", { name: "Save changes" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Add your name.");
    expect(name).toHaveAccessibleDescription("Add your name.");
    expect(name).toHaveFocus();
    expect(calls(fetch, "PATCH me/profile")).toHaveLength(0);
  });

  it("lets a member without a profile add one", async () => {
    const { user, fetch } = open("/portal/account", {
      "GET auth/session": MEMBER,
      "GET me": { account: account("active", { personId: null }), person: null },
      "POST me/profile": (init) =>
        json(
          { account: account("active"), person: { id: "p_newperson1", ...JSON.parse(init.body) } },
          201,
        ),
    });
    expect(await screen.findByText(/don't have a profile yet/)).toBeInTheDocument();
    expect(screen.getByLabelText("Full name")).toHaveValue("Pat Example");
    await user.type(screen.getByLabelText("Major(s)"), "Economics");
    await user.click(screen.getByRole("button", { name: "Add my profile" }));
    expect(await screen.findByText("Your profile is in the directory.")).toBeInTheDocument();
    const [created] = calls(fetch, "POST me/profile");
    expect(created.body).toMatchObject({
      name: "Pat Example",
      status: "new_member",
      majors: "Economics",
    });
  });

  it("starts a new profile in the class of the invite the account came in with", async () => {
    const { user, fetch } = open("/portal/account", {
      "GET auth/session": MEMBER,
      "GET me": {
        account: account("active", { personId: null, invitePledgeClass: "Omicron" }),
        person: null,
      },
      "POST me/profile": (init) =>
        json(
          { account: account("active"), person: { id: "p_newperson1", ...JSON.parse(init.body) } },
          201,
        ),
    });
    expect(await screen.findByLabelText(/Pledge class/)).toHaveValue("Omicron");
    await user.click(screen.getByRole("button", { name: "Add my profile" }));
    expect(await screen.findByText("Your profile is in the directory.")).toBeInTheDocument();
    const [created] = calls(fetch, "POST me/profile");
    expect(created.body).toMatchObject({ pledgeClass: "Omicron" });
  });

  it("lets a member pick a photo, see it and save it with the version", async () => {
    const { user, fetch } = open("/portal/account", {
      "GET auth/session": MEMBER,
      "GET me": ME,
      "POST photos": json({ photo: "upload:madeupphoto0000000001" }, 201),
      "PATCH me/profile": (init) => ({
        person: { ...ME.person, ...JSON.parse(init.body), version: 4 },
      }),
    });
    const file = new File(["png"], "me.png", { type: "image/png" });
    await user.upload(await screen.findByLabelText("Add a photo"), file);
    expect(await screen.findByRole("img", { name: "Preview, not saved yet" })).toHaveAttribute(
      "src",
      expect.stringMatching(/^data:image\/png;base64,/),
    );
    await user.click(screen.getByRole("button", { name: "Save photo" }));
    expect(await screen.findByText("Your photo is saved.")).toBeInTheDocument();

    const [upload] = fetch.mock.calls.filter(([url]) => url === "/api/portal/photos");
    expect(upload[1].body).toBe(file);
    expect(upload[1].headers["Content-Type"]).toBe("image/png");
    const [patch] = calls(fetch, "PATCH me/profile");
    expect(patch.body).toEqual({ photo: "upload:madeupphoto0000000001" });
    expect(patch.headers["If-Match"]).toBe("3");
    expect(screen.queryByRole("img", { name: "Preview, not saved yet" })).not.toBeInTheDocument();
    expect(screen.getByLabelText("Change your photo")).toBeInTheDocument();
  });

  it("refuses other files and shows the API's problem with a photo", async () => {
    const { user } = open("/portal/account", {
      "GET auth/session": MEMBER,
      "GET me": ME,
      "POST photos": fail(413, "too_large", "That photo is over 1.5 MB."),
    });
    const input = await screen.findByLabelText("Add a photo");
    await userEvent
      .setup({ applyAccept: false })
      .upload(input, new File(["gif"], "me.gif", { type: "image/gif" }));
    expect(screen.getByRole("alert")).toHaveTextContent("Use a WebP, JPEG or PNG image.");
    expect(input).toHaveAttribute("aria-invalid", "true");
    expect(screen.queryByRole("button", { name: "Save photo" })).not.toBeInTheDocument();

    await user.upload(input, new File(["jpg"], "me.jpg", { type: "image/jpeg" }));
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Save photo" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("That photo is over 1.5 MB.");
  });

  it("saves the photo again after a conflict without uploading it twice", async () => {
    let tries = 0;
    const { user, fetch } = open("/portal/account", {
      "GET auth/session": MEMBER,
      "GET me": () => ({ ...ME, person: { ...ME.person, version: tries ? 5 : 3 } }),
      "POST photos": json({ photo: "upload:madeupphoto0000000002" }, 201),
      "PATCH me/profile": (init) =>
        tries++ === 0
          ? fail(409, "version_conflict", "This changed meanwhile.")
          : { person: { ...ME.person, ...JSON.parse(init.body), version: 6 } },
    });
    await user.upload(
      await screen.findByLabelText("Add a photo"),
      new File(["webp"], "me.webp", { type: "image/webp" }),
    );
    await user.click(screen.getByRole("button", { name: "Save photo" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(/changed somewhere else/);
    await user.click(screen.getByRole("button", { name: "Save photo" }));
    expect(await screen.findByText("Your photo is saved.")).toBeInTheDocument();

    expect(fetch.mock.calls.filter(([url]) => url === "/api/portal/photos")).toHaveLength(1);
    const [first, second] = calls(fetch, "PATCH me/profile");
    expect(first.headers["If-Match"]).toBe("3");
    expect(second.headers["If-Match"]).toBe("5");
    expect(second.body).toEqual({ photo: "upload:madeupphoto0000000002" });
  });

  it("lets a member without a profile add a photo once it exists", async () => {
    const created = { ...ME.person, enrichedFields: [], version: 1 };
    const { user, fetch } = open("/portal/account", {
      "GET auth/session": MEMBER,
      "GET me": { account: account("active", { personId: null }), person: null },
      "POST me/profile": json({ account: account("active"), person: created }, 201),
      "POST photos": json({ photo: "upload:madeupphoto0000000003" }, 201),
      "PATCH me/profile": (init) => ({ person: { ...created, ...JSON.parse(init.body) } }),
    });
    expect(await screen.findByText(/don't have a profile yet/)).toBeInTheDocument();
    expect(screen.queryByLabelText("Add a photo")).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Add my profile" }));
    await user.upload(
      await screen.findByLabelText("Add a photo"),
      new File(["png"], "me.png", { type: "image/png" }),
    );
    await user.click(screen.getByRole("button", { name: "Save photo" }));
    expect(await screen.findByText("Your photo is saved.")).toBeInTheDocument();
    expect(calls(fetch, "PATCH me/profile")[0].headers["If-Match"]).toBe("1");
  });

  it("offers Google sign-in to the brother password", async () => {
    mockGoogle();
    const { user, fetch } = open("/portal/account", {
      "GET auth/session": READER,
      "POST auth/google": { ...MEMBER, decision: "existing" },
      "GET me": ME,
    });
    expect(
      await screen.findByText(/sign in with google to edit your profile/i),
    ).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Sign in with Google" }));
    expect(await screen.findByRole("button", { name: "Edit profile" })).toBeInTheDocument();
    expect(calls(fetch, "POST auth/google")[0].body).toEqual({ credential: "google-id-token" });
  });
});
