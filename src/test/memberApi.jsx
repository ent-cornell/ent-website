// A fake portal API for the Profile and Account page tests. Every name, address and id here is
// made up: the repository is public.
import { render, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { vi } from "vitest";
import App from "../App";

const CLIENT_ID = "test-client.apps.googleusercontent.com";
export const account = (status, extra = {}) => ({
  id: "a_testaccount",
  name: "Pat Example",
  email: "pat@example.com",
  personId: status === "active" ? "p_patexample" : null,
  role: "member",
  status,
  requestNote: null,
  ...extra,
});
export const MEMBER = {
  authenticated: true,
  kind: "account",
  role: "member",
  status: "active",
  account: account("active"),
  person: null,
  expiresAt: null,
  features: { google: true, googleClientId: CLIENT_ID },
};
/** A brother reading with the shared password: no account, no profile. */
export const READER = { ...MEMBER, kind: "password", role: "reader", account: null };
export const PAT = {
  id: "p_patexample",
  name: "Pat Example",
  status: "active",
  gradYear: 2027,
  pledgeClass: "Xi",
  majors: "Computer Science",
  linkedin: "https://www.linkedin.com/in/made-up-pat",
  version: 3,
};
const BOOTSTRAP = {
  people: [PAT],
  ventures: [],
  contacts: [],
  interactions: [],
  competitions: [],
  resources: [],
  classes: [],
};

export const json = (body, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
export const fail = (status, code, message) => json({ error: { code, message } }, status);

/** Answers "METHOD path" from `routes`: a body, a Response, or a function of the request that
 * gives one, now or later. */
export function open(path, routes) {
  const fetch = vi.fn(async (url, init = {}) => {
    const key = `${init.method ?? "GET"} ${url.replace("/api/portal/", "").split("?")[0]}`;
    const answer = { "GET bootstrap": BOOTSTRAP, ...routes }[key];
    if (answer === undefined) return fail(404, "not_found", "Not found.");
    const result = typeof answer === "function" ? await answer(init) : answer;
    return result instanceof Response ? result : json(result);
  });
  vi.stubGlobal("fetch", fetch);
  window.history.pushState({}, "", path);
  render(<App />);
  return { fetch, user: userEvent.setup() };
}
export const calls = (fetch, key) =>
  fetch.mock.calls
    .filter(([url, init]) => `${init.method} ${url.replace("/api/portal/", "")}` === key)
    .map(([, init]) => ({ body: JSON.parse(init.body ?? "null"), headers: init.headers }));

const googleScript = () =>
  document.head.querySelector('script[src="https://accounts.google.com/gsi/client"]');

/** Google's script fails to load, once the page has asked for it. */
export async function failGoogle() {
  await waitFor(() => {
    if (!googleScript()) throw new Error("The page hasn't asked for Google's script.");
  });
  googleScript().dispatchEvent(new Event("error"));
}

/** Google's script, with a button that signs in as soon as it is clicked. */
export function mockGoogle() {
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
