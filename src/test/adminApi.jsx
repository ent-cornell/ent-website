// A fake portal API for the Admin page tests. Every name, email and id here is made up: the
// repository is public.
import { render } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { vi } from "vitest";
import App from "../App";

const ADMIN = {
  authenticated: true,
  kind: "account",
  role: "admin",
  status: "active",
  account: { id: "a_adminself", personId: "p_alexadmin", role: "admin", status: "active" },
  person: null,
  expiresAt: null,
  features: { google: false, googleClientId: null },
};
export const person = (id, name) => ({ id, name, status: "active", version: 1 });
export const BOOTSTRAP = {
  people: [
    person("p_alexadmin", "Alex Admin"),
    person("p_patexample", "Pat Example"),
    person("p_samexample", "Sam Sample"),
  ],
  ventures: [],
  contacts: [],
  interactions: [],
  competitions: [],
  resources: [],
  classes: [{ id: "k_omicron000", name: "Omicron" }],
};
export const account = (id, name, status, extra = {}) => ({
  id,
  name,
  email: `${name.split(" ")[0].toLowerCase()}@example.com`,
  personId: null,
  role: "member",
  status,
  requestNote: null,
  createdAt: "2026-12-01T12:00:00.000Z",
  lastLoginAt: null,
  version: 3,
  ...extra,
});
export const ACCOUNTS = [
  account("a_adminself", "Alex Admin", "active", { role: "admin", personId: "p_alexadmin" }),
  account("a_pending01", "Pat Example", "pending", { requestNote: "Omicron, class of 2029" }),
];

export const json = (body, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
export const fail = (status, code, message, fields) =>
  json({ error: { code, message, fields } }, status);

/** Answers "METHOD path" from `routes`: a body, a Response, or a function of the request. */
function mockApi(routes) {
  const fetch = vi.fn(async (url, init = {}) => {
    const path = url.replace("/api/portal/", "").split("?")[0];
    const answer = routes[`${init.method ?? "GET"} ${path}`];
    if (answer === undefined) return fail(404, "not_found", "Not found.");
    const result = typeof answer === "function" ? answer(init, url) : answer;
    return result instanceof Response ? result : json(result);
  });
  vi.stubGlobal("fetch", fetch);
  return fetch;
}
export const calls = (fetch, key) =>
  fetch.mock.calls
    .filter(([url, init]) => `${init.method} ${url.replace("/api/portal/", "")}` === key)
    .map(([, init]) => ({ init, body: init.body ? JSON.parse(init.body) : undefined }));

export function openAdmin(section, routes = {}) {
  const fetch = mockApi({
    "GET auth/session": ADMIN,
    "GET bootstrap": BOOTSTRAP,
    "GET admin/accounts": { accounts: ACCOUNTS },
    ...routes,
  });
  window.history.pushState({}, "", `/portal/admin${section ? `?section=${section}` : ""}`);
  render(<App />);
  return { fetch, user: userEvent.setup() };
}
