import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import App from "../../App";

// The Account page's Contact email and Sign-in sections, against a fake portal API. Every
// name and address here is made up: the repository is public.
const CLIENT_ID = "test-client.apps.googleusercontent.com";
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
  authenticated: true,
  kind: "account",
  role: "member",
  status: "active",
  account: account("active"),
  person: null,
  expiresAt: null,
  features: { google: true, googleClientId: CLIENT_ID },
};
const PAT = { id: "p_patexample", name: "Pat Example", status: "active", version: 3 };
const BOOTSTRAP = {
  people: [PAT],
  ventures: [],
  contacts: [],
  interactions: [],
  competitions: [],
  resources: [],
  classes: [],
};
const ME = { account: account("active"), person: { ...PAT, enrichedFields: [] } };

const json = (body, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
const fail = (status, code, message) => json({ error: { code, message } }, status);

/** Answers "METHOD path" from `routes`: a body, a Response, or a function of the request. */
function open(path, routes) {
  const fetch = vi.fn(async (url, init = {}) => {
    const key = `${init.method ?? "GET"} ${url.replace("/api/portal/", "").split("?")[0]}`;
    const answer = { "GET bootstrap": BOOTSTRAP, ...routes }[key];
    if (answer === undefined) return fail(404, "not_found", "Not found.");
    const result = typeof answer === "function" ? answer(init) : answer;
    return result instanceof Response ? result : json(result);
  });
  vi.stubGlobal("fetch", fetch);
  window.history.pushState({}, "", path);
  render(<App />);
  return { fetch, user: userEvent.setup() };
}
const calls = (fetch, key) =>
  fetch.mock.calls
    .filter(([url, init]) => `${init.method} ${url.replace("/api/portal/", "")}` === key)
    .map(([, init]) => ({ body: JSON.parse(init.body ?? "null"), headers: init.headers }));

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

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  delete window.google;
});

describe("Account settings", () => {
  it("shows the Google account a member signs in with and moves it to another one", async () => {
    const google = mockGoogle();
    const { user, fetch } = open("/portal/account", {
      "GET auth/session": MEMBER,
      "GET me": ME,
      "POST me/google": { account: account("active", { email: "pat.personal@example.com" }) },
    });
    const section = within(await screen.findByRole("region", { name: "Sign-in" }));
    expect(section.getByText("pat@example.com")).toBeInTheDocument();
    expect(section.queryByRole("button", { name: "Sign in with Google" })).toBeNull();
    await user.click(section.getByRole("button", { name: "Use another Google account" }));
    expect(section.getByText(/pat@example\.com no longer signs you in/)).toBeInTheDocument();
    // Google's button usually offers the account already in use: the page says how to pick another.
    expect(section.getByText(/Use another account/)).toBeInTheDocument();
    expect(google.renderButton).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ text: "continue_with" }),
    );
    await user.click(section.getByRole("button", { name: "Sign in with Google" }));
    expect(
      await section.findByText(
        "You now sign in with pat.personal@example.com. Your old Google account no longer signs you in.",
      ),
    ).toBeInTheDocument();
    expect(section.getByText("pat.personal@example.com", { selector: "strong" })).toBeVisible();
    expect(calls(fetch, "POST me/google")[0].body).toEqual({ credential: "google-id-token" });
  });

  it("says what the API answers when the new Google account is taken", async () => {
    mockGoogle();
    const { user } = open("/portal/account", {
      "GET auth/session": MEMBER,
      "GET me": ME,
      "POST me/google": fail(
        409,
        "conflict",
        "That Google account already has its own portal account. Ask an admin to move your profile to it.",
      ),
    });
    const section = within(await screen.findByRole("region", { name: "Sign-in" }));
    await user.click(section.getByRole("button", { name: "Use another Google account" }));
    await user.click(section.getByRole("button", { name: "Sign in with Google" }));
    expect(await section.findByRole("alert")).toHaveTextContent(
      /Ask an admin to move your profile/,
    );
    expect(section.getByText("pat@example.com")).toBeInTheDocument();
  });

  it("moves focus to the instructions and back to the button on Cancel", async () => {
    mockGoogle();
    const { user } = open("/portal/account", { "GET auth/session": MEMBER, "GET me": ME });
    const section = within(await screen.findByRole("region", { name: "Sign-in" }));
    await user.click(section.getByRole("button", { name: "Use another Google account" }));
    expect(document.activeElement.tagName).toBe("P");
    expect(document.activeElement).toHaveTextContent(/Sign in to the Google account you want/);
    await user.click(section.getByRole("button", { name: "Cancel" }));
    expect(section.getByRole("button", { name: "Use another Google account" })).toHaveFocus();
  });

  it("says Google's button didn't load without sending the member to the brother password", async () => {
    const { user } = open("/portal/account", { "GET auth/session": MEMBER, "GET me": ME });
    const section = within(await screen.findByRole("region", { name: "Sign-in" }));
    await user.click(section.getByRole("button", { name: "Use another Google account" }));
    const script = document.head.querySelector(
      'script[src="https://accounts.google.com/gsi/client"]',
    );
    script.dispatchEvent(new Event("error"));
    expect(
      await section.findByText("Google sign-in didn't load. Check your connection and try again."),
    ).toBeInTheDocument();
    expect(section.queryByText(/brother password/)).toBeNull();
  });

  it("lets a member without a profile move their sign-in too", async () => {
    open("/portal/account", {
      "GET auth/session": MEMBER,
      "GET me": { account: account("active", { personId: null }), person: null },
    });
    const section = within(await screen.findByRole("region", { name: "Sign-in" }));
    expect(section.getByRole("button", { name: "Use another Google account" })).toBeVisible();
    expect(screen.queryByRole("region", { name: "Contact email" })).toBeNull();
  });

  it("changes the contact email with the profile's version", async () => {
    const withEmail = { ...ME, person: { ...ME.person, email: "pat@school.example" } };
    let tries = 0;
    const { user, fetch } = open("/portal/account", {
      "GET auth/session": MEMBER,
      "GET me": withEmail,
      "PATCH me/profile": (init) =>
        tries++ === 0
          ? json(
              {
                error: {
                  code: "conflict",
                  message: "That value is already used by another record.",
                  fields: { email: "already used" },
                },
              },
              409,
            )
          : { person: { ...withEmail.person, ...JSON.parse(init.body), version: 4 } },
    });
    const section = within(await screen.findByRole("region", { name: "Contact email" }));
    expect(section.getByText(/where the chapter reaches you/)).toBeInTheDocument();
    expect(section.getByText("pat@school.example")).toBeInTheDocument();
    await user.click(section.getByRole("button", { name: "Change email" }));
    const input = section.getByLabelText("Email");
    expect(input).toHaveValue("pat@school.example");
    await user.clear(input);
    await user.type(input, "taken@example.com");
    await user.click(section.getByRole("button", { name: "Save email" }));
    expect(await section.findByRole("alert")).toHaveTextContent(
      "Another profile already uses that email.",
    );
    expect(input).toHaveAccessibleDescription("Another profile already uses that email.");
    await user.clear(input);
    await user.type(input, "pat.personal@example.com");
    await user.click(section.getByRole("button", { name: "Save email" }));
    expect(await screen.findByText("Your contact email is saved.")).toBeInTheDocument();
    expect(section.getByText("pat.personal@example.com")).toBeInTheDocument();
    const [, saved] = calls(fetch, "PATCH me/profile");
    expect(saved.body).toEqual({ email: "pat.personal@example.com" });
    expect(saved.headers["If-Match"]).toBe("3");
  });

  describe("a new profile", () => {
    it("starts a new profile in the class of the invite the account came in with", async () => {
      const { user, fetch } = open("/portal/account", {
        "GET auth/session": MEMBER,
        "GET me": {
          account: account("active", { personId: null, invitePledgeClass: "Omicron" }),
          person: null,
        },
        "POST me/profile": (init) =>
          json(
            {
              account: account("active"),
              person: { id: "p_newperson1", ...JSON.parse(init.body) },
            },
            201,
          ),
      });
      expect(await screen.findByLabelText(/Pledge class/)).toHaveValue("Omicron");
      await user.click(screen.getByRole("button", { name: "Add my profile" }));
      expect(await screen.findByText("Your profile is in the directory.")).toBeInTheDocument();
      const [created] = calls(fetch, "POST me/profile");
      expect(created.body).toMatchObject({ pledgeClass: "Omicron" });
    });
  });
});
