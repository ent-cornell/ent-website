import { screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  person,
  BOOTSTRAP,
  account,
  ACCOUNTS,
  json,
  fail,
  calls,
  openAdmin,
} from "../../test/adminApi";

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
    // A mismatch is an error, said aloud and shown in red on the field typed second.
    expect(screen.getByRole("alert")).toHaveTextContent("The two passwords don't match.");
    expect(screen.getByLabelText("Type it again")).toHaveAttribute("aria-invalid", "true");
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

  it("names every kind of entry in the audit log, never by its id", async () => {
    const actions = [
      "auth.code",
      "account.google",
      "account.move",
      "record.refused",
      "import",
      "brothers-page",
    ];
    openAdmin("audit", {
      "GET admin/audit": {
        entries: actions.map((action, i) => ({
          id: 20 - i,
          at: "2026-12-12T15:00:00.000Z",
          actor: "Alex Admin",
          action,
          collection: action === "record.refused" ? "people" : null,
          recordId: action === "record.refused" ? "p_patexample" : null,
          details: {},
        })),
      },
    });
    expect(await screen.findByText("Typed an invite code")).toBeInTheDocument();
    expect(screen.getByText("Asked to switch to another Google account")).toBeInTheDocument();
    expect(screen.getByText("Moved a profile to another account")).toBeInTheDocument();
    expect(screen.getByText("Was refused a change to person Pat Example")).toBeInTheDocument();
    expect(screen.getByText("Imported data")).toBeInTheDocument();
    expect(screen.getByText("Imported the Brothers page")).toBeInTheDocument();
    for (const action of actions) expect(screen.queryByText(action)).toBeNull();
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

  it("lists the classes newest first, as History does", async () => {
    const classes = ["Gamma", "Theta", "Alpha", "Beta", "Delta"].map((name, i) => ({
      id: `k_${name.toLowerCase().padEnd(10, "0")}`,
      name,
      semester: "Fall 2020",
      version: 1,
      order: i,
    }));
    openAdmin("classes", { "GET bootstrap": { ...BOOTSTRAP, classes } });
    const list = await screen.findByRole("list", { name: "Pledge classes" });
    const names = within(list)
      .getAllByRole("listitem")
      .map((row) => row.querySelector("strong").textContent);
    expect(names).toEqual(["Theta", "Delta", "Gamma", "Beta", "Alpha"]);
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
