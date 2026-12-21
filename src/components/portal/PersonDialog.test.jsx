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
const ACCOUNT = { id: "a_testaccount", personId: "p_patexample", role: "member", status: "active" };
const MEMBER = { ...READER, kind: "account", role: "member", status: "active", account: ACCOUNT };

const PAT = { id: "p_patexample", name: "Pat Example", status: "active", version: 1 };
const BOOTSTRAP = {
  people: [PAT, { id: "p_samexample", name: "Sam Sample", status: "alumni", version: 1 }],
  ventures: [],
  contacts: [],
  interactions: [],
  competitions: [],
  resources: [],
  classes: [],
};

const json = (body, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });

function open(session) {
  const fetch = vi.fn(async (url, init = {}) => {
    const path = url.replace("/api/portal/", "").split("?")[0];
    if (path === "auth/session") return json(session);
    if (path === "bootstrap") return json(BOOTSTRAP);
    if (path === "me") return json({ account: ACCOUNT, person: PAT });
    return json({ error: { code: "not_found", message: `No ${init.method} ${path}` } }, 404);
  });
  vi.stubGlobal("fetch", fetch);
  window.history.pushState({}, "", "/portal");
  render(<App />);
  return userEvent.setup();
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("A brother's card in the portal", () => {
  it("takes a member from their own card to Profile, where they edit it", async () => {
    const user = open(MEMBER);
    await user.click(await screen.findByRole("button", { name: /Pat Example/ }));
    const card = await screen.findByRole("dialog", { name: "Pat Example" });
    const edit = within(card).getByRole("link", { name: "Edit your profile" });
    expect(edit).toHaveAttribute("href", "/portal/profile");

    await user.click(edit);
    expect(await screen.findByRole("heading", { name: "Profile" })).toBeInTheDocument();
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(await screen.findByRole("button", { name: "Edit profile" })).toBeInTheDocument();
  });

  it("offers a member no edit on someone else's card", async () => {
    const user = open(MEMBER);
    await user.click(await screen.findByRole("button", { name: /Sam Sample/ }));
    const card = await screen.findByRole("dialog", { name: "Sam Sample" });
    expect(within(card).queryByRole("link", { name: "Edit your profile" })).toBeNull();
  });

  it("offers no edit to a brother reading with the password", async () => {
    const user = open(READER);
    await user.click(await screen.findByRole("button", { name: /Pat Example/ }));
    const card = await screen.findByRole("dialog", { name: "Pat Example" });
    expect(within(card).queryByRole("link", { name: "Edit your profile" })).toBeNull();
  });
});
