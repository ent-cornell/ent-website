import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import App from "../../App";
import { loadImage, mockCanvas, wordmark } from "../../test/images";

// A fake portal API. Every name, email and id here is made up: the repository is public.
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
const person = (id, name) => ({ id, name, status: "active", version: 1 });
const BOOTSTRAP = {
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
const account = (id, name, status, extra = {}) => ({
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
const ACCOUNTS = [
  account("a_adminself", "Alex Admin", "active", { role: "admin", personId: "p_alexadmin" }),
  account("a_pending01", "Pat Example", "pending", { requestNote: "Omicron, class of 2029" }),
];

const json = (body, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
const fail = (status, code, message, fields) => json({ error: { code, message, fields } }, status);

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
const calls = (fetch, key) =>
  fetch.mock.calls
    .filter(([url, init]) => `${init.method} ${url.replace("/api/portal/", "")}` === key)
    .map(([, init]) => ({ init, body: init.body ? JSON.parse(init.body) : undefined }));

function openAdmin(section, routes = {}) {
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

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("Admin accounts", () => {
  it("lists pending accounts first, with their note", async () => {
    openAdmin();
    await screen.findByText("1 waiting for approval, shown first.");
    const list = screen.getByRole("region", { name: "Accounts" });
    const items = within(list).getAllByRole("listitem");
    expect(within(items[0]).getByText("Pat Example", { selector: "strong" })).toBeVisible();
    expect(within(items[0]).getByText("Omicron, class of 2029")).toBeInTheDocument();
    expect(within(items[1]).getByText("Alex Admin", { selector: "strong" })).toBeVisible();
  });

  it("approves an account and links it to a profile in one step", async () => {
    const { fetch, user } = openAdmin("accounts", {
      "PATCH admin/accounts/a_pending01": (init) =>
        json({
          account: { ...ACCOUNTS[1], ...JSON.parse(init.body), version: 4 },
        }),
    });
    const row = (await screen.findByText("Pat Example", { selector: "strong" })).closest("li");
    // A profile another account holds is not offered.
    const profile = within(row).getByLabelText("Profile");
    expect(within(profile).queryByText("Alex Admin")).toBeNull();
    await user.selectOptions(profile, "p_patexample");
    await user.click(within(row).getByRole("button", { name: "Approve" }));

    const [call] = calls(fetch, "PATCH admin/accounts/a_pending01");
    expect(call.body).toEqual({ status: "active", personId: "p_patexample" });
    expect(call.init.headers["If-Match"]).toBe("3");
    expect(await within(row).findByText("Active")).toBeInTheDocument();
    expect(within(row).getByText(/Profile: Pat Example/)).toBeInTheDocument();
  });

  it("offers no Remove admin or Disable on the admin's own row", async () => {
    openAdmin("accounts");
    const row = (await screen.findByText("You")).closest("li");
    expect(within(row).queryByRole("button", { name: "Remove admin" })).toBeNull();
    expect(within(row).queryByRole("button", { name: "Disable" })).toBeNull();
    expect(within(row).getByText(/another admin has to/i)).toBeInTheDocument();
    // Other rows keep them.
    const other = screen.getByText("Pat Example", { selector: "strong" }).closest("li");
    expect(within(other).getByRole("button", { name: "Disable" })).toBeInTheDocument();
  });
});

describe("Admin profile moves", () => {
  const OLD = account("a_samold0001", "Sam Sample", "active", {
    personId: "p_samexample",
    email: "sam@school.example",
  });
  const NEW = account("a_samnew0001", "Sam Sample", "pending", {
    email: "sam.personal@example.com",
  });

  it("moves a profile to a new account after asking, and shows both accounts changed", async () => {
    const { fetch, user } = openAdmin("accounts", {
      "GET admin/accounts": { accounts: [...ACCOUNTS, OLD, NEW] },
      "POST admin/accounts/a_samnew0001/move": {
        from: { ...OLD, status: "disabled", personId: null, version: 4 },
        to: { ...NEW, status: "active", personId: "p_samexample", version: 4 },
      },
    });
    const meta = await screen.findByText(/sam\.personal@example\.com/);
    const row = meta.closest("li");
    await user.click(within(row).getByRole("button", { name: "Move a profile here" }));
    const select = within(row).getByLabelText("Profile to move here");
    // Your own profile is never offered: moving it would disable your account.
    expect(within(select).queryByText(/Alex Admin/)).toBeNull();
    expect(within(row).getByRole("button", { name: "Move profile" })).toBeDisabled();
    await user.selectOptions(select, "a_samold0001");
    await user.click(within(row).getByRole("button", { name: "Move profile" }));
    expect(
      within(row).getByText(
        "Move Sam Sample's profile to sam.personal@example.com? sam@school.example loses it and is disabled, so it can't sign in anymore.",
      ),
    ).toBeInTheDocument();
    expect(calls(fetch, "POST admin/accounts/a_samnew0001/move")).toHaveLength(0);
    await user.click(within(row).getByRole("button", { name: "Yes, move it" }));

    const [call] = calls(fetch, "POST admin/accounts/a_samnew0001/move");
    expect(call.body).toEqual({ fromAccountId: "a_samold0001", personId: "p_samexample" });
    expect(await within(row).findByText("Active")).toBeInTheDocument();
    expect(within(row).getByText(/Profile: Sam Sample/)).toBeInTheDocument();
    const old = screen.getByText(/sam@school\.example/).closest("li");
    expect(within(old).getByText("Disabled")).toBeInTheDocument();
    expect(within(old).getByText("sam@school.example · No profile")).toBeInTheDocument();
    expect(within(old).queryByRole("button", { name: "Save profile" })).toBeNull();
  });

  it("shows the API's answer when the profile moved meanwhile", async () => {
    const { user } = openAdmin("accounts", {
      "GET admin/accounts": { accounts: [...ACCOUNTS, OLD, NEW] },
      "POST admin/accounts/a_samnew0001/move": fail(
        409,
        "conflict",
        "That profile isn't on that account anymore. Reload and try again.",
      ),
    });
    const row = (await screen.findByText(/sam\.personal@example\.com/)).closest("li");
    await user.click(within(row).getByRole("button", { name: "Move a profile here" }));
    await user.selectOptions(within(row).getByLabelText("Profile to move here"), "a_samold0001");
    await user.click(within(row).getByRole("button", { name: "Move profile" }));
    await user.click(within(row).getByRole("button", { name: "Yes, move it" }));
    expect(await within(row).findByText(/isn't on that account anymore/)).toBeInTheDocument();
    expect(within(row).getByText("Waiting")).toBeInTheDocument();
  });

  it("offers no move to an account that has a profile or is disabled", async () => {
    openAdmin("accounts", {
      "GET admin/accounts": {
        accounts: [...ACCOUNTS, OLD, { ...NEW, status: "disabled" }],
      },
    });
    await screen.findByText(/sam\.personal@example\.com/);
    // A waiting account with no profile is offered one.
    const waiting = screen.getByText("Pat Example", { selector: "strong" }).closest("li");
    expect(
      within(waiting).getByRole("button", { name: "Move a profile here" }),
    ).toBeInTheDocument();
    const old = screen.getByText(/sam@school\.example/).closest("li");
    expect(within(old).queryByRole("button", { name: "Move a profile here" })).toBeNull();
    const off = screen.getByText(/sam\.personal@example\.com/).closest("li");
    expect(within(off).queryByRole("button", { name: "Move a profile here" })).toBeNull();
  });
});

describe("Admin invites", () => {
  const INVITE = {
    id: "inv_abc123",
    label: "Omicron class",
    pledgeClass: "Omicron",
    personId: null,
    role: "member",
    maxUses: 20,
    uses: 3,
    expiresAt: "2026-12-27T12:00:00.000Z",
    createdBy: "Alex Admin",
    revokedAt: null,
    valid: true,
  };

  it("makes an invite, shows its link and code once with copy buttons, and lists it", async () => {
    const url = "https://www.example.com/portal/join#invite=made-up-token";
    const code = "7KQ2-M9XD";
    const { fetch, user } = openAdmin("invites", {
      "GET admin/invites": { invites: [] },
      "POST admin/invites": (init) =>
        json(
          {
            invite: { ...INVITE, ...JSON.parse(init.body), uses: 0, hasCode: true },
            token: "t",
            url,
            code,
          },
          201,
        ),
    });
    await user.type(await screen.findByLabelText("Note"), "Omicron class");
    await user.type(screen.getByLabelText("Pledge class"), "Omicron");
    await user.clear(screen.getByLabelText("Uses"));
    await user.type(screen.getByLabelText("Uses"), "20");
    await user.clear(screen.getByLabelText("Days it works"));
    await user.type(screen.getByLabelText("Days it works"), "7");
    await user.click(screen.getByRole("button", { name: "Make invite" }));

    expect(calls(fetch, "POST admin/invites")[0].body).toEqual({
      label: "Omicron class",
      pledgeClass: "Omicron",
      role: "member",
      maxUses: 20,
      expiresInDays: 7,
    });
    expect(await screen.findByLabelText("Invite link")).toHaveValue(url);
    expect(screen.getByLabelText("Invite code")).toHaveValue(code);
    expect(screen.getByText(/They won't be shown again/)).toBeInTheDocument();
    expect(
      screen.getByText(/Send the link, or tell people to sign in with Google .* type the code/),
    ).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Copy link" }));
    // user-event puts a clipboard of its own on navigator.
    expect(await navigator.clipboard.readText()).toBe(url);
    await user.click(screen.getByRole("button", { name: "Copy code" }));
    expect(await navigator.clipboard.readText()).toBe(code);
    expect(screen.getAllByText("Copied.")).toHaveLength(2);
    expect(screen.getByText(/0 of 20 used · Link and code/)).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Done" }));
    expect(screen.queryByLabelText("Invite link")).toBeNull();
    expect(screen.queryByLabelText("Invite code")).toBeNull();
  });

  it("shows an admin invite's link alone, since it has no code", async () => {
    const url = "https://www.example.com/portal/join#invite=admin-token";
    const { user } = openAdmin("invites", {
      "GET admin/invites": { invites: [] },
      "POST admin/invites": (init) =>
        json(
          { invite: { ...INVITE, ...JSON.parse(init.body), uses: 0 }, token: "t", url, code: null },
          201,
        ),
    });
    await user.type(await screen.findByLabelText("Note"), "Next admin");
    await user.selectOptions(screen.getByLabelText("Makes a"), "admin");
    await user.selectOptions(screen.getByLabelText(/needed for an admin link/), "p_patexample");
    await user.click(screen.getByRole("button", { name: "Make invite" }));
    expect(await screen.findByLabelText("Invite link")).toHaveValue(url);
    expect(screen.queryByLabelText("Invite code")).toBeNull();
    expect(screen.getByText(/An admin invite has no code/)).toBeInTheDocument();
  });

  it("makes a chapter code in one click: anyone, 500 uses, 60 days", async () => {
    const { fetch, user } = openAdmin("invites", {
      "GET admin/invites": { invites: [] },
      "POST admin/invites": (init) =>
        json(
          {
            invite: { ...INVITE, ...JSON.parse(init.body), pledgeClass: null, uses: 0 },
            token: "t",
            url: "https://www.example.com/portal/join#invite=chapter-token",
            code: "AB12-CD34",
          },
          201,
        ),
    });
    expect(await screen.findByText(/One code for everyone in the chapter/)).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Make a chapter code" }));
    expect(calls(fetch, "POST admin/invites")[0].body).toEqual({
      label: "Chapter code",
      role: "member",
      maxUses: 500,
      expiresInDays: 60,
    });
    expect(await screen.findByLabelText("Invite code")).toHaveValue("AB12-CD34");
    expect(screen.getByText("Chapter code", { selector: "strong" })).toBeInTheDocument();
  });

  it("makes an admin link for one person, once", async () => {
    const { user } = openAdmin("invites", { "GET admin/invites": { invites: [] } });
    await user.selectOptions(await screen.findByLabelText("Makes a"), "admin");
    expect(screen.getByLabelText("Uses")).toBeDisabled();
    expect(screen.getByLabelText("Days it works")).toHaveValue(2);
    expect(screen.getByLabelText(/needed for an admin link/)).toBeRequired();
  });

  it("shows what the API says is wrong with a field", async () => {
    const { user } = openAdmin("invites", {
      "GET admin/invites": { invites: [] },
      "POST admin/invites": fail(400, "invalid", "Check the invite.", {
        expiresInDays: "at most 60",
      }),
    });
    await user.type(await screen.findByLabelText("Note"), "Late link");
    await user.click(screen.getByRole("button", { name: "Make invite" }));
    expect(await screen.findByText("at most 60")).toBeInTheDocument();
    expect(screen.getByText("Check the invite.")).toBeInTheDocument();
  });

  it("turns off an open link", async () => {
    const { fetch, user } = openAdmin("invites", {
      "GET admin/invites": { invites: [INVITE] },
      "POST admin/invites/inv_abc123/revoke": {
        invite: { ...INVITE, revokedAt: "2026-12-13T12:00:00.000Z", valid: false },
      },
    });
    const row = (await screen.findByText("Omicron class")).closest("li");
    expect(within(row).getByText("Open")).toBeInTheDocument();
    await user.click(within(row).getByRole("button", { name: "Turn off" }));
    expect(await within(row).findByText("Turned off")).toBeInTheDocument();
    expect(within(row).queryByRole("button", { name: "Turn off" })).toBeNull();
    expect(calls(fetch, "POST admin/invites/inv_abc123/revoke")).toHaveLength(1);
  });
});

describe("Admin tools", () => {
  it("changes the brother password after it is typed twice", async () => {
    const { fetch, user } = openAdmin("passwords", { "POST admin/password": { ok: true } });
    await user.type(await screen.findByLabelText("New password"), "new-made-up-pass");
    await user.type(screen.getByLabelText("Type it again"), "something-else");
    await user.click(screen.getByRole("button", { name: "Change password" }));
    expect(screen.getByText("The two passwords don't match.")).toBeInTheDocument();
    expect(calls(fetch, "POST admin/password")).toHaveLength(0);

    await user.clear(screen.getByLabelText("Type it again"));
    await user.type(screen.getByLabelText("Type it again"), "new-made-up-pass");
    await user.click(screen.getByRole("button", { name: "Change password" }));
    expect(await screen.findByText(/Share the new brother password/)).toBeInTheDocument();
    expect(calls(fetch, "POST admin/password")[0].body).toEqual({
      kind: "brother",
      password: "new-made-up-pass",
    });
    expect(screen.getByLabelText("New password")).toHaveValue("");
  });

  it("shows each new password on its own and hides both again after a save", async () => {
    const { user } = openAdmin("passwords", { "POST admin/password": { ok: true } });
    const first = await screen.findByLabelText("New password");
    const second = screen.getByLabelText("Type it again");
    const [showFirst, showSecond] = screen.getAllByRole("button", { name: "Show password" });
    await user.type(first, "new-made-up-pass");
    await user.click(showFirst);
    expect(first).toHaveAttribute("type", "text");
    expect(first).toHaveFocus();
    expect(second).toHaveAttribute("type", "password");
    await user.click(second);
    await user.type(second, "new-made-up-pass");
    await user.click(showSecond);
    expect(second).toHaveAttribute("type", "text");
    expect(screen.getAllByRole("button", { name: "Show password", pressed: true })).toHaveLength(2);
    await user.click(screen.getByRole("button", { name: "Change password" }));
    expect(await screen.findByText(/Share the new brother password/)).toBeInTheDocument();
    expect(first).toHaveAttribute("type", "password");
    expect(second).toHaveAttribute("type", "password");
    for (const button of screen.getAllByRole("button", { name: "Show password" })) {
      expect(button).toHaveAttribute("aria-pressed", "false");
    }
  });

  it("restores a deleted record and reloads the portal's data", async () => {
    const { fetch, user } = openAdmin("deleted", {
      "GET admin/deleted": {
        items: [
          {
            collection: "ventures",
            item: {
              id: "v_madeupco00",
              name: "Made Up Co",
              deletedAt: "2026-12-10T12:00:00.000Z",
              updatedBy: "Alex Admin",
            },
          },
        ],
      },
      "POST ventures/v_madeupco00/restore": { item: { id: "v_madeupco00" } },
    });
    const row = (await screen.findByText("Made Up Co")).closest("li");
    expect(within(row).getByText(/Venture · Deleted Dec 1\d, 2026 · by Alex Admin/)).toBeVisible();
    const before = calls(fetch, "GET bootstrap").length;
    await user.click(within(row).getByRole("button", { name: "Restore" }));
    expect(await screen.findByText("Nothing is deleted.")).toBeInTheDocument();
    await waitFor(() => expect(calls(fetch, "GET bootstrap").length).toBe(before + 1));
  });

  it("shows the audit log and pages back to older entries", async () => {
    const entry = (id, extra) => ({
      id,
      at: "2026-12-12T15:00:00.000Z",
      actor: "Alex Admin",
      action: "record.update",
      collection: "people",
      recordId: "p_patexample",
      details: { changed: ["bio"] },
      ...extra,
    });
    const first = Array.from({ length: 50 }, (_, i) => entry(100 - i));
    const { fetch, user } = openAdmin("audit", {
      "GET admin/audit": (init, url) =>
        json({
          entries: url.includes("beforeId=51")
            ? [entry(50, { action: "invite.create", collection: null, recordId: null })]
            : first,
        }),
    });
    expect(await screen.findAllByText("Edited person Pat Example")).toHaveLength(50);
    expect(screen.getAllByText("(bio)")).toHaveLength(50);
    await user.click(screen.getByRole("button", { name: "Show older" }));
    expect(await screen.findByText("Made an invite link")).toBeInTheDocument();
    expect(calls(fetch, "GET admin/audit?limit=50&beforeId=51")).toHaveLength(1);
    expect(screen.queryByRole("button", { name: "Show older" })).toBeNull();
  });

  it("names the semester update in the audit log", async () => {
    openAdmin("audit", {
      "GET admin/audit": {
        entries: [
          {
            id: 7,
            at: "2027-06-01T04:00:00.000Z",
            actor: "semester update",
            action: "people.semester",
            collection: "people",
            recordId: null,
            details: { alumni: ["p_patexample", "p_samexample"], active: ["p_alexadmin"] },
          },
        ],
      },
    });
    expect(await screen.findByText("Semester update")).toBeInTheDocument();
    expect(
      screen.getByText("Moved 2 people to alumni and 1 new member to active"),
    ).toBeInTheDocument();
  });

  it("adds a pledge class with its semester and saves a class's semester", async () => {
    const { fetch, user } = openAdmin("classes", {
      "GET bootstrap": {
        ...BOOTSTRAP,
        people: [...BOOTSTRAP.people, { ...person("p_newone0000", "New One"), pledgeClass: "Pi" }],
        classes: [{ id: "k_omicron000", name: "Omicron", version: 2 }],
        suggestedNextClass: "Pi",
      },
      "POST classes": (init) =>
        json({ item: { id: "k_pi00000000", ...JSON.parse(init.body) } }, 201),
      "PATCH classes/k_omicron000": (init) => json({ item: JSON.parse(init.body) }),
    });
    expect(await screen.findByRole("heading", { name: "Pledge classes" })).toBeInTheDocument();
    expect(screen.getByText(/Named on people but not added yet: Pi\./)).toBeInTheDocument();
    expect(screen.getByText(/stay new members/)).toBeInTheDocument();
    const form = screen.getByRole("heading", { name: "Add a class" }).closest("form");
    expect(within(form).getByLabelText("Name")).toHaveValue("Pi");
    const semester = within(form).getByLabelText("Semester");
    await user.clear(semester);
    await user.type(semester, "Spring 2027");
    await user.click(within(form).getByRole("button", { name: "Add class" }));
    await waitFor(() =>
      expect(calls(fetch, "POST classes")[0]?.body).toEqual({
        name: "Pi",
        semester: "Spring 2027",
      }),
    );
    const row = screen.getByRole("list", { name: "Pledge classes" });
    await user.type(within(row).getByLabelText("Semester"), "Fall 2026");
    await user.click(within(row).getByRole("button", { name: "Save" }));
    await waitFor(() =>
      expect(calls(fetch, "PATCH classes/k_omicron000")[0]?.body).toEqual({
        semester: "Fall 2026",
      }),
    );
  });

  it("suggests a semester a new class can finish and flags people who won't move on their own", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    // 8 pm on November 30 in Ithaca: December 1 in UTC, when a new class would get Spring.
    vi.setSystemTime(new Date("2026-12-01T01:00:00Z"));
    const member = (id, name, extra) => ({ ...person(id, name), ...extra });
    const { user } = openAdmin("classes", {
      "GET bootstrap": {
        ...BOOTSTRAP,
        people: [
          member("p_late000001", "Lee Late", { status: "new_member", pledgeClass: "Xi" }),
          member("p_spaced0001", "Sky Spaced", { pledgeClass: "Alpha  Beta", gradYear: 2030 }),
          member("p_noyear0001", "Noa Noyear", { status: "active" }),
          member("p_alum000001", "Ari Alum", { status: "alumni" }),
        ],
        classes: [
          { id: "k_xi00000000", name: "Xi", semester: "Spring 2026", version: 1 },
          { id: "k_alphabeta0", name: "Alpha Beta", semester: "Fall 2026", version: 1 },
        ],
        suggestedNextClass: "Omicron",
      },
    });
    expect(await screen.findByRole("heading", { name: "Pledge classes" })).toBeInTheDocument();
    vi.useRealTimers();
    const form = screen.getByRole("heading", { name: "Add a class" }).closest("form");
    expect(within(form).getByLabelText("Semester")).toHaveValue("Fall 2026");
    expect(screen.queryByText(/Named on people but not added yet/)).not.toBeInTheDocument();
    const rows = screen.getByRole("list", { name: "Pledge classes" });
    expect(
      within(rows).getByText(
        "Spring 2026 has ended, so its 1 new member will not turn active on their own. Move them to active by hand.",
      ),
    ).toBeInTheDocument();
    expect(within(rows).queryAllByText(/has ended/)).toHaveLength(1);
    expect(
      screen.getByText(
        "2 current members have no graduation year, so they will not become alumni on their own: Lee Late, Noa Noyear.",
      ),
    ).toBeInTheDocument();
    await user.clear(within(form).getByLabelText("Semester"));
    await user.type(within(form).getByLabelText("Semester"), "Fall 2020");
    expect(
      within(form).getByText(/^Fall 2020 has already ended, so this class's new members would not/),
    ).toBeInTheDocument();
  });

  it("saves the export as a JSON file", async () => {
    // jsdom has no object URLs.
    const createObjectURL = vi.fn(() => "blob:made-up");
    Object.assign(URL, { createObjectURL, revokeObjectURL: vi.fn() });
    const click = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
    const { user } = openAdmin("export", {
      "GET admin/export": { exportedAt: "2026-12-13T09:00:00.000Z", collections: { people: [] } },
    });
    await user.click(await screen.findByRole("button", { name: "Download export" }));
    expect(await screen.findByText("Saved ent-portal-2026-12-13.json.")).toBeInTheDocument();
    expect(click).toHaveBeenCalledTimes(1);
    const link = click.mock.contexts[0];
    expect(link.download).toBe("ent-portal-2026-12-13.json");
    const file = createObjectURL.mock.calls[0][0];
    expect(file.type).toBe("application/json");
    expect(JSON.parse(await file.text()).collections).toEqual({ people: [] });
    delete URL.createObjectURL;
    delete URL.revokeObjectURL;
  });
});

// The ventures an admin checks before they show on entcornell.com, and those changed since.
describe("Admin entcornell.com", () => {
  const venture = (id, name, extra) => ({
    id,
    name,
    founderIds: ["p_patexample"],
    website: `https://${id}.example.com`,
    createdAt: "2026-11-01T12:00:00.000Z",
    updatedAt: "2026-12-02T12:00:00.000Z",
    updatedBy: "Pat Example",
    version: 5,
    canEdit: true,
    ...extra,
  });
  const APPROVED_AT = "2026-12-01T12:00:00.000Z";
  const VENTURES = [
    venture("v_waiting001", "Waiting Labs", {
      showOnSite: true,
      siteApproved: false,
      logo: "upload:WaitingLabsLogo0000000",
    }),
    venture("v_changed001", "Changed Labs", {
      showOnSite: true,
      siteApproved: true,
      siteApprovedAt: APPROVED_AT,
    }),
    venture("v_settled01", "Settled Labs", {
      showOnSite: true,
      siteApproved: true,
      siteApprovedAt: "2026-12-03T12:00:00.000Z",
    }),
    venture("v_private01", "Private Labs", { showOnSite: false, siteApproved: false }),
    venture("v_offsite01", "Offsite Labs", {
      showOnSite: false,
      siteApproved: true,
      siteApprovedAt: APPROVED_AT,
    }),
  ];
  const routes = (extra = {}) => ({
    "GET bootstrap": { ...BOOTSTRAP, ventures: VENTURES },
    "PATCH ventures/v_waiting001": { item: {} },
    "PATCH ventures/v_changed001": { item: {} },
    ...extra,
  });
  const listNames = (name) =>
    within(screen.getByRole("list", { name }))
      .getAllByRole("listitem")
      .map((item) => within(item).getByText(/Labs$/, { selector: "strong" }).textContent);

  it("counts the ventures waiting where an admin sees it, on the nav and the section", async () => {
    openAdmin("accounts", routes());
    const nav = await screen.findByRole("navigation", { name: "Portal" });
    expect(
      await within(nav).findByRole("link", { name: "Admin, 1 waiting for approval" }),
    ).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "entcornell.com (1)" })).toBeInTheDocument();
  });

  it("scrolls the Admin tab into view again when it widens, as when its count or a font loads", async () => {
    const observed = [];
    vi.stubGlobal(
      "ResizeObserver",
      class {
        constructor(callback) {
          this.callback = callback;
        }
        observe(element) {
          observed.push({ element, callback: this.callback });
        }
        disconnect() {}
      },
    );
    const scrolled = vi.spyOn(Element.prototype, "scrollIntoView");
    openAdmin("site", routes());
    const nav = await screen.findByRole("navigation", { name: "Portal" });
    const tab = await within(nav).findByRole("link", { name: "Admin, 1 waiting for approval" });
    await waitFor(() => expect(observed.map(({ element }) => element)).toContain(tab));
    const before = scrolled.mock.contexts.filter((element) => element === tab).length;
    observed.findLast(({ element }) => element === tab).callback([]);
    expect(scrolled.mock.contexts.filter((element) => element === tab)).toHaveLength(before + 1);
    expect(scrolled.mock.calls.at(-1)[0]).toEqual({ inline: "center", block: "nearest" });
  });

  it("lists the ventures waiting and those changed since approval, and no others", async () => {
    openAdmin("site", routes());
    await screen.findByRole("heading", { name: "entcornell.com" });
    expect(screen.getByRole("heading", { name: "Ventures waiting (1)" })).toBeInTheDocument();
    expect(listNames("Ventures waiting for approval")).toEqual(["Waiting Labs"]);
    expect(listNames("Ventures changed since approval")).toEqual(["Changed Labs"]);
    const row = screen.getByText("Waiting Labs", { selector: "strong" }).closest("li");
    expect(within(row).getByText(/Founded by Pat Example/)).toBeInTheDocument();
    // The logo the public page would show, so an admin sees it before approving.
    const logo = within(row).getByRole("img", { name: "Waiting Labs logo" });
    expect(logo).toHaveAttribute("src", "/api/portal/photos/WaitingLabsLogo0000000");
    // Fitted as the cards fit it: a light wordmark on transparency, whole on the dark tile.
    mockCanvas(wordmark([255, 255, 255, 255]));
    loadImage(logo, 900, 169);
    expect(logo).toHaveClass("portal-admin-logo", "is-shown", "is-contain");
    expect(logo).toHaveStyle({ backgroundColor: "#111111" });
    expect(
      within(row).getByRole("link", { name: "https://v_waiting001.example.com" }),
    ).toHaveAttribute("href", "https://v_waiting001.example.com");
  });

  it("approves a waiting venture with the version it saw, then reloads", async () => {
    const { fetch, user } = openAdmin("site", routes());
    await user.click(await screen.findByRole("button", { name: "Approve: Waiting Labs" }));
    await waitFor(() => expect(calls(fetch, "PATCH ventures/v_waiting001")).toHaveLength(1));
    const [call] = calls(fetch, "PATCH ventures/v_waiting001");
    expect(call.body).toEqual({ siteApproved: true });
    expect(call.init.headers["If-Match"]).toBe("5");
    await waitFor(() => expect(calls(fetch, "GET bootstrap")).toHaveLength(2));
  });

  it("approves a changed venture again, or takes it off", async () => {
    const { fetch, user } = openAdmin("site", routes());
    await user.click(await screen.findByRole("button", { name: "Looks fine: Changed Labs" }));
    await waitFor(() => expect(calls(fetch, "PATCH ventures/v_changed001")).toHaveLength(1));
    await waitFor(() => expect(calls(fetch, "GET bootstrap")).toHaveLength(2));
    await user.click(screen.getByRole("button", { name: "Take off: Changed Labs" }));
    await waitFor(() => expect(calls(fetch, "PATCH ventures/v_changed001")).toHaveLength(2));
    expect(calls(fetch, "PATCH ventures/v_changed001").map((call) => call.body)).toEqual([
      { siteApproved: true },
      { siteApproved: false, showOnSite: false },
    ]);
  });

  it("shows the API's refusal on the row", async () => {
    const { user } = openAdmin(
      "site",
      routes({
        "PATCH ventures/v_waiting001": fail(409, "version_conflict", "Someone changed this."),
      }),
    );
    await user.click(await screen.findByRole("button", { name: "Approve: Waiting Labs" }));
    const row = screen.getByText("Waiting Labs", { selector: "strong" }).closest("li");
    expect(await within(row).findByRole("alert")).toHaveTextContent("Someone changed this.");
  });

  it("opens a venture in its form, with the approval box", async () => {
    const { user } = openAdmin("site", routes());
    await user.click(await screen.findByRole("button", { name: "Open Waiting Labs" }));
    const form = screen.getByRole("dialog", { name: "Edit Waiting Labs" });
    expect(
      within(form).getByText("Waiting for an admin to check it before it shows on entcornell.com."),
    ).toBeInTheDocument();
    expect(within(form).getByLabelText("Approved for entcornell.com")).not.toBeChecked();
    await user.click(within(form).getByRole("button", { name: "Cancel" }));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("says when nothing is waiting or changed", async () => {
    openAdmin("site", routes({ "GET bootstrap": BOOTSTRAP }));
    expect(await screen.findByText("No venture is waiting.")).toBeInTheDocument();
    expect(screen.getByText("No approved venture has changed since.")).toBeInTheDocument();
    expect(screen.getByText("No brother is waiting.")).toBeInTheDocument();
    expect(screen.getByText("No approved brother has changed since.")).toBeInTheDocument();
    const nav = screen.getByRole("navigation", { name: "Portal" });
    expect(within(nav).getByRole("link", { name: "Admin" })).toBeInTheDocument();
  });
});

// The brothers whose cards wait for an admin before they show on entcornell.com/brothers.
describe("Admin entcornell.com, brothers", () => {
  const APPROVED_AT = "2026-12-01T12:00:00.000Z";
  const brother = (id, name, extra) => ({
    ...person(id, name),
    pledgeClass: "Xi",
    gradYear: 2028,
    email: `${name.split(" ")[0].toLowerCase()}@example.com`,
    updatedAt: "2026-12-02T12:00:00.000Z",
    updatedBy: name,
    version: 4,
    ...extra,
  });
  const PEOPLE = [
    person("p_alexadmin", "Alex Admin"),
    brother("p_waitingb01", "Wai Brother", {
      showOnSite: true,
      siteApproved: false,
      photo: "/headshots/WaiBrother.webp",
      photoFocus: 20,
      majors: "Economics",
      minors: "Music",
      involvement: "Debate team",
      hobbies: "Climbing",
    }),
    brother("p_changedb01", "Cha Brother", {
      showOnSite: true,
      siteApproved: true,
      siteApprovedAt: APPROVED_AT,
      showEmailOnSite: true,
      siteRole: "President",
      siteRoleOrder: 1,
    }),
    // Left out: hidden, alumni, not shown.
    brother("p_hiddenb001", "Hid Brother", { showOnSite: true, hidden: true }),
    brother("p_alumb00001", "Alu Brother", { showOnSite: true, status: "alumni" }),
    brother("p_offb000001", "Off Brother", { showOnSite: false }),
  ];
  const routes = (extra = {}) => ({
    "GET bootstrap": { ...BOOTSTRAP, people: PEOPLE },
    "PATCH people/p_waitingb01": { item: {} },
    "PATCH people/p_changedb01": { item: {} },
    ...extra,
  });
  const listNames = (name) =>
    within(screen.getByRole("list", { name }))
      .getAllByRole("listitem")
      .map((item) => within(item).getByText(/Brother$/, { selector: "strong" }).textContent);

  it("counts and lists the brothers waiting and those changed since approval, and no others", async () => {
    openAdmin("site", routes());
    expect(await screen.findByRole("button", { name: "entcornell.com (1)" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Brothers waiting (1)" })).toBeInTheDocument();
    expect(listNames("Brothers waiting for approval")).toEqual(["Wai Brother"]);
    expect(listNames("Brothers changed since approval")).toEqual(["Cha Brother"]);
    const row = screen.getByText("Cha Brother", { selector: "strong" }).closest("li");
    expect(
      within(row).getByText(/President · Xi class · Class of 2028 · Shows cha@example.com/),
    ).toBeInTheDocument();
    // The card's free text, so an admin sees what they approve.
    const waiting = screen.getByText("Wai Brother", { selector: "strong" }).closest("li");
    const headshot = within(waiting).getByRole("img", { name: /as the card crops it/ });
    expect(headshot.style.objectPosition).toMatch(/20%$/);
    for (const text of [
      "Majors: Economics",
      "Minors: Music",
      "Involvement: Debate team",
      "Hobbies: Climbing",
    ]) {
      expect(within(waiting).getByText(text)).toBeInTheDocument();
    }
  });

  it("approves a waiting brother and takes a changed one off, with the version it saw", async () => {
    const { fetch, user } = openAdmin("site", routes());
    await user.click(await screen.findByRole("button", { name: "Approve: Wai Brother" }));
    await waitFor(() => expect(calls(fetch, "PATCH people/p_waitingb01")).toHaveLength(1));
    const [approve] = calls(fetch, "PATCH people/p_waitingb01");
    expect(approve.body).toEqual({ siteApproved: true });
    expect(approve.init.headers["If-Match"]).toBe("4");
    await user.click(screen.getByRole("button", { name: "Take off: Cha Brother" }));
    await waitFor(() => expect(calls(fetch, "PATCH people/p_changedb01")).toHaveLength(1));
    expect(calls(fetch, "PATCH people/p_changedb01")[0].body).toEqual({
      siteApproved: false,
      showOnSite: false,
    });
  });

  it("opens a brother's profile, where an admin sets the e-board role and its order", async () => {
    const { fetch, user } = openAdmin("site", routes());
    await user.click(await screen.findByRole("button", { name: "Open Cha Brother" }));
    const dialog = await screen.findByRole("dialog", { name: "Cha Brother" });
    expect(within(dialog).getByText("On entcornell.com/brothers.")).toBeInTheDocument();
    const role = within(dialog).getByLabelText("E-board role");
    expect(role).toHaveValue("President");
    await user.clear(role);
    await user.type(role, "VP Finance");
    const order = within(dialog).getByLabelText("E-board order");
    await user.clear(order);
    await user.type(order, "3");
    await user.click(within(dialog).getByRole("button", { name: "Save card settings" }));
    await waitFor(() => expect(calls(fetch, "PATCH people/p_changedb01")).toHaveLength(1));
    const [call] = calls(fetch, "PATCH people/p_changedb01");
    expect(call.body).toEqual({ siteRole: "VP Finance", siteRoleOrder: 3 });
    expect(call.init.headers["If-Match"]).toBe("4");
  });

  it("sets the note a brother's card shows and its place in the pledge class", async () => {
    const { fetch, user } = openAdmin("site", routes());
    await user.click(await screen.findByRole("button", { name: "Open Cha Brother" }));
    const dialog = await screen.findByRole("dialog", { name: "Cha Brother" });
    await user.type(within(dialog).getByLabelText("Card note"), "Currently Away");
    await user.type(within(dialog).getByLabelText("Order in pledge class"), "2");
    await user.click(within(dialog).getByRole("button", { name: "Save card settings" }));
    await waitFor(() => expect(calls(fetch, "PATCH people/p_changedb01")).toHaveLength(1));
    expect(calls(fetch, "PATCH people/p_changedb01")[0].body).toEqual({
      siteNote: "Currently Away",
      siteOrder: 2,
    });
  });
});
