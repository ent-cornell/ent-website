import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import App from "../../App";
import { alumni } from "../AlumniData";
import { brotherhood } from "../BrothersData";
import { findPeople, people } from "./people";
import { pastEboards } from "./historyData";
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
const BOOTSTRAP = {
  people: [
    person("p_patexample", "Pat Example", { interests: ["Chess", "Climbing"], gradYear: 2027 }),
    person("p_samexample", "Sam Sample", { interests: ["Chess", "Climbing", "Golf"] }),
  ],
  ventures: [{ id: "v_madeupco00", name: "Made Up Co", founderIds: ["p_patexample"] }],
  contacts: [],
  interactions: [],
  competitions: [],
  resources: [],
  classes: [],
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
    const { user, fetch } = open("/portal/join?invite=made-up-token", {
      "GET auth/session": SIGNED_OUT,
      "GET auth/invite": { valid: true, reason: null, label: "Xi class", pledgeClass: "Xi" },
      "POST auth/google": { ...MEMBER, decision: "invite" },
    });
    expect(await screen.findByText(/you're invited: xi class/i)).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Sign in with Google" }));
    expect(await screen.findByText("Member Directory")).toBeInTheDocument();
    expect(sent(fetch, "POST auth/google").body).toEqual({
      credential: "google-id-token",
      invite: "made-up-token",
    });
    expect(window.location.search).toBe("");
  });

  it("says when an invite link no longer works", async () => {
    open("/portal?invite=old-token", {
      "GET auth/session": SIGNED_OUT,
      "GET auth/invite": { valid: false, reason: "expired", label: null, pledgeClass: null },
    });
    expect(await screen.findByText(/invite link has expired/i)).toBeInTheDocument();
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
  it("lists every active member and alum once", () => {
    expect(people).toHaveLength(brotherhood.flatMap((g) => g.members).length + alumni.length);
    expect(new Set(people.map((p) => p.email)).size).toBe(people.length);
  });

  it("combines the search with the filters", () => {
    const found = findPeople("computer", { status: "Alumni", year: "2026" });
    expect(found.length).toBeGreaterThan(0);
    expect(found.every((p) => p.isAlum && p.year === "2026")).toBe(true);
    expect(findPeople("SCHNIEROW sadie", {}).map((p) => p.name)).toEqual(["Sadie Schnierow"]);
  });

  it("filters from the page and clears", async () => {
    const user = openSignedIn("/portal");
    expect(await screen.findByText(`${people.length} members`)).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Filter" }));
    await user.selectOptions(screen.getByLabelText("Status"), "Alumni");
    expect(screen.getByText(`${alumni.length} members`)).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Clear" }));
    expect(screen.getByText(`${people.length} members`)).toBeInTheDocument();
  });
});

describe("History", () => {
  it("only names people who are in the directory", () => {
    const names = new Set(people.map((p) => p.name));
    const unknown = pastEboards
      .flatMap((e) => e.positions.flatMap((p) => p.people))
      .filter((name) => !names.has(name));
    expect(unknown).toEqual([]);
  });

  it("opens each name's profile", async () => {
    const user = openSignedIn("/portal/history");
    await user.click((await screen.findAllByRole("button", { name: "Christine Zhou" }))[0]);
    const profile = screen.getByRole("dialog", { name: "Christine Zhou" });
    expect(within(profile).getByRole("link", { name: /email christine/i })).toBeInTheDocument();
    await user.click(within(profile).getByRole("button", { name: "Close" }));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });
});

describe("Connections", () => {
  it("lists a topic's people and opens them", async () => {
    const user = openSignedIn("/portal/connections");
    await user.click(await screen.findByRole("button", { name: "Ventures" }));
    await user.click(screen.getByRole("button", { name: /^Stride/ }));
    await user.click(screen.getByRole("button", { name: "Kate Stiens" }));
    expect(screen.getByRole("dialog", { name: "Kate Stiens" })).toBeInTheDocument();
  });

  it("finds an interest for almost everyone", () => {
    const without = people.filter((p) => p.interests.length === 0).map((p) => p.name);
    expect(without.length).toBeLessThan(people.length * 0.05);
  });
});
