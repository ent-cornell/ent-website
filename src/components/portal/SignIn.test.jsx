import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import App from "../../App";
import { failGoogle } from "../../test/memberApi";

// The portal's way in and out. A fake API: every value here is made up, the repository is public.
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
const BOOTSTRAP = {
  people: [],
  ventures: [],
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

function open(path, routes) {
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url, init = {}) => {
      const key = `${init.method ?? "GET"} ${url.replace("/api/portal/", "").split("?")[0]}`;
      const answer = { "GET bootstrap": BOOTSTRAP, ...routes }[key];
      if (answer === undefined) return json({ error: { code: "not_found" } }, 404);
      return answer instanceof Response ? answer : json(answer);
    }),
  );
  window.history.pushState({}, "", path);
  render(<App />);
  return userEvent.setup();
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("The portal's sign-in screen", () => {
  it("keeps saying why Sign in is off while the visitor types", async () => {
    const user = open("/portal", {
      "GET auth/session": SIGNED_OUT,
      "POST auth/login": json(
        { error: { code: "rate_limited", message: "Too many tries." } },
        429,
        { "Retry-After": "120" },
      ),
    });
    await user.type(await screen.findByLabelText("Password"), "guess");
    await user.click(screen.getByRole("button", { name: "Sign in" }));
    expect(await screen.findByText("Too many tries. Try again in 2 minutes.")).toBeInTheDocument();
    await user.type(screen.getByLabelText("Password"), "x");
    expect(screen.getByText("Too many tries. Try again in 2 minutes.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Sign in" })).toBeDisabled();
  });

  it("points to the brother password when Google's button can't load", async () => {
    open("/portal", {
      "GET auth/session": {
        ...SIGNED_OUT,
        features: { google: true, googleClientId: "test-client.apps.googleusercontent.com" },
      },
    });
    expect(await screen.findByLabelText("Password")).toBeInTheDocument();
    await failGoogle();
    expect(
      await screen.findByText(/Check your connection, or use the brother password\./),
    ).toBeInTheDocument();
  });

  it("opens at its top after signing out of a scrolled page", async () => {
    const user = open("/portal/account", {
      "GET auth/session": READER,
      "POST auth/logout": SIGNED_OUT,
    });
    const signOut = await screen.findByRole("button", { name: "Sign out" });
    const scrollTo = vi.spyOn(window, "scrollTo");
    await user.click(signOut);
    expect(await screen.findByLabelText("Password")).toBeInTheDocument();
    expect(scrollTo).toHaveBeenCalledWith(0, 0);
  });
});
