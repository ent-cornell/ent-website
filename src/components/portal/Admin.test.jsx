import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import App from "../../App";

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

  it("shows the API's error when an admin tries to demote themself", async () => {
    const { user } = openAdmin("accounts", {
      "PATCH admin/accounts/a_adminself": fail(
        403,
        "forbidden",
        "You can't remove your own admin role or disable your own account.",
      ),
    });
    const row = (await screen.findByText("You")).closest("li");
    await user.click(within(row).getByRole("button", { name: "Remove admin" }));
    expect(await within(row).findByRole("alert")).toHaveTextContent(
      "You can't remove your own admin role",
    );
    expect(within(row).getByText("Admin")).toBeInTheDocument();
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

  it("makes a link, shows it once with a copy button, and lists it", async () => {
    const url = "https://www.example.com/portal/join#invite=made-up-token";
    const { fetch, user } = openAdmin("invites", {
      "GET admin/invites": { invites: [] },
      "POST admin/invites": (init) =>
        json({ invite: { ...INVITE, ...JSON.parse(init.body), uses: 0 }, token: "t", url }, 201),
    });
    await user.type(await screen.findByLabelText("Note"), "Omicron class");
    await user.type(screen.getByLabelText("Pledge class"), "Omicron");
    await user.clear(screen.getByLabelText("Uses"));
    await user.type(screen.getByLabelText("Uses"), "20");
    await user.clear(screen.getByLabelText("Days it works"));
    await user.type(screen.getByLabelText("Days it works"), "7");
    await user.click(screen.getByRole("button", { name: "Make link" }));

    expect(calls(fetch, "POST admin/invites")[0].body).toEqual({
      label: "Omicron class",
      pledgeClass: "Omicron",
      role: "member",
      maxUses: 20,
      expiresInDays: 7,
    });
    expect(await screen.findByLabelText("Invite link")).toHaveValue(url);
    expect(screen.getByText(/It won't be shown again/)).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Copy" }));
    // user-event puts a clipboard of its own on navigator.
    expect(await navigator.clipboard.readText()).toBe(url);
    expect(screen.getByText("Copied.")).toBeInTheDocument();
    expect(screen.getByText(/0 of 20 used/)).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Done" }));
    expect(screen.queryByLabelText("Invite link")).toBeNull();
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
    await user.click(screen.getByRole("button", { name: "Make link" }));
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
