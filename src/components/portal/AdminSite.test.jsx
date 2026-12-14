import { screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { loadImage, mockCanvas, wordmark } from "../../test/images";
import { person, BOOTSTRAP, fail, calls, openAdmin } from "../../test/adminApi";

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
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
    // The section loads on its own, so the first test in this file waits for it too.
    expect(await screen.findByRole("button", { name: "entcornell.com (1)" })).toBeInTheDocument();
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
