import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import App from "../../App";

// A fake portal API. Every name and id here is made up: the repository is public.
const READER = {
  authenticated: true,
  kind: "password",
  role: "reader",
  status: "active",
  account: null,
  person: null,
  expiresAt: null,
  features: { google: true, googleClientId: "test-client.apps.googleusercontent.com" },
};
const MEMBER = {
  ...READER,
  kind: "account",
  role: "member",
  account: { id: "a_testaccount", name: "Pat Example", personId: "p_patexample", status: "active" },
};
const ADMIN = { ...MEMBER, role: "admin", account: { ...MEMBER.account, role: "admin" } };
const person = (id, name) => ({ id, name, status: "active", version: 1 });
const BOOTSTRAP = {
  people: [person("p_patexample", "Pat Example"), person("p_samexample", "Sam Sample")],
  ventures: [
    {
      id: "v_ledgerly00",
      name: "Ledgerly",
      tagline: "Bookkeeping for campus clubs.",
      sectors: ["Fintech", "B2B"],
      status: "active",
      foundedYear: 2025,
      founderIds: ["p_samexample"],
      programs: ["eLab"],
      website: "https://ledgerly.example.com",
      hiring: true,
      createdAt: "2026-01-01T00:00:00Z",
      version: 4,
    },
    {
      id: "v_brightpth0",
      name: "Brightpath",
      tagline: "Study plans that adapt.",
      sectors: ["AI", "Education"],
      status: "acquired",
      foundedYear: 2023,
      founderIds: ["p_patexample"],
      programs: ["Kessler Fellows"],
      stage: "launched",
      showOnSite: true,
      createdAt: "2025-01-01T00:00:00Z",
      version: 2,
    },
  ],
  contacts: [],
  interactions: [],
  competitions: [],
  resources: [],
  classes: [],
};

const json = (body, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

// Each venture carries canEdit for the viewer, as the API sends it: admins may change any, the
// brother password none, and a member those they founded or that have no founders.
function forViewer(session, bootstrap = BOOTSTRAP) {
  const canEdit = (venture) =>
    session.role === "admin" ||
    (session.kind === "account" &&
      (!venture.founderIds?.length || venture.founderIds.includes(session.account.personId)));
  return {
    ...bootstrap,
    ventures: bootstrap.ventures.map((venture) => ({ ...venture, canEdit: canEdit(venture) })),
  };
}

function open(path, session, routes = {}) {
  const fetch = vi.fn(async (url, init = {}) => {
    const key = `${init.method ?? "GET"} ${url.replace("/api/portal/", "").split("?")[0]}`;
    const answer = {
      "GET auth/session": session,
      "GET bootstrap": forViewer(session),
      ...routes,
    }[key];
    if (answer === undefined) return json({ error: { code: "not_found", message: "No." } }, 404);
    const result = typeof answer === "function" ? answer(init) : answer;
    return result instanceof Response ? result : json(result);
  });
  vi.stubGlobal("fetch", fetch);
  window.history.pushState({}, "", path);
  render(<App />);
  return { fetch, user: userEvent.setup() };
}
const calls = (fetch, key) =>
  fetch.mock.calls.filter(
    ([url, init]) => `${init.method} ${url.replace("/api/portal/", "")}` === key,
  );
const shownVentures = () =>
  [...document.querySelectorAll(".portal-venture h2")].map((heading) => heading.textContent);

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("Ventures page", () => {
  it("shows each venture as a card, most recently founded first", async () => {
    open("/portal/ventures", READER);
    const card = (await screen.findByRole("heading", { name: "Ledgerly" })).closest("li");
    expect(within(card).getByText("Bookkeeping for campus clubs.")).toBeInTheDocument();
    expect(within(card).getByText("Fintech")).toBeInTheDocument();
    expect(within(card).getByText("Active")).toBeInTheDocument();
    expect(within(card).getByText("Hiring")).toBeInTheDocument();
    expect(within(card).getByText("eLab")).toBeInTheDocument();
    expect(within(card).getByRole("link", { name: "Website" })).toHaveAttribute(
      "href",
      "https://ledgerly.example.com",
    );
    expect(shownVentures()).toEqual(["Ledgerly", "Brightpath"]);
  });

  it("opens a founder's profile from the card", async () => {
    const { user } = open("/portal/ventures", READER);
    const card = (await screen.findByRole("heading", { name: "Ledgerly" })).closest("li");
    await user.click(within(card).getByRole("button", { name: "Sam Sample" }));
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByRole("heading", { name: "Sam Sample" })).toBeInTheDocument();
  });

  it("reads its filters from the address and keeps them there", async () => {
    const { user } = open("/portal/ventures?sector=AI", READER);
    await screen.findByRole("heading", { name: "Brightpath" });
    expect(shownVentures()).toEqual(["Brightpath"]);
    expect(screen.getByRole("button", { name: "Filter (1)" })).toHaveAttribute(
      "aria-expanded",
      "true",
    );

    await user.click(screen.getByRole("button", { name: "Fintech" }));
    expect(shownVentures()).toEqual(["Ledgerly", "Brightpath"]);
    expect(window.location.search).toBe("?sector=AI&sector=Fintech");

    await user.click(screen.getByRole("button", { name: "A to Z" }));
    expect(shownVentures()).toEqual(["Brightpath", "Ledgerly"]);
    expect(window.location.search).toContain("sort=name");

    await user.selectOptions(screen.getByLabelText("Status"), "Acquired");
    expect(shownVentures()).toEqual(["Brightpath"]);

    await user.click(screen.getByRole("button", { name: "Clear" }));
    expect(window.location.search).toBe("?sort=name");
    expect(shownVentures()).toEqual(["Brightpath", "Ledgerly"]);
  });

  it("searches founders and filters by program and hiring", async () => {
    const { user } = open("/portal/ventures", READER);
    await user.type(await screen.findByLabelText("Search ventures"), "pat");
    expect(shownVentures()).toEqual(["Brightpath"]);
    await user.clear(screen.getByLabelText("Search ventures"));

    await user.click(screen.getByRole("button", { name: "Filter" }));
    const program = screen.getByLabelText("Program");
    expect(
      within(program)
        .getAllByRole("option")
        .map((o) => o.textContent),
    ).toEqual(["All", "eLab", "Kessler Fellows"]);
    await user.selectOptions(program, "Kessler Fellows");
    expect(shownVentures()).toEqual(["Brightpath"]);
    await user.selectOptions(program, "All");
    await user.click(screen.getByLabelText("Hiring"));
    expect(shownVentures()).toEqual(["Ledgerly"]);
    expect(window.location.search).toBe("?hiring=1");
  });

  it("tells brother password readers how to add theirs", async () => {
    open("/portal/ventures", READER);
    expect(await screen.findByText(/Sign in with Google to add your venture/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Add your venture" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /^Edit/ })).not.toBeInTheDocument();
  });

  it("lets a member add a venture, with sectors in order, a program and themselves", async () => {
    const { user, fetch } = open("/portal/ventures", MEMBER, {
      "POST ventures": { item: { id: "v_newventur0" } },
    });
    await user.click(await screen.findByRole("button", { name: "Add your venture" }));
    const form = screen.getByRole("dialog", { name: "Add your venture" });
    // The member is already one of the founders.
    expect(within(form).getByRole("button", { name: "Remove Pat Example" })).toBeInTheDocument();

    await user.type(within(form).getByLabelText("Name"), "Greenloop");
    const sectors = within(form).getByRole("group", { name: "Sectors" });
    for (const sector of ["Climate", "Consumer goods", "B2B"]) {
      await user.click(within(sectors).getByRole("button", { name: sector }));
    }
    // Three is the most.
    expect(within(sectors).getByRole("button", { name: "AI" })).toBeDisabled();
    // A new venture starts active and off the public page, which would name its founders.
    expect(within(form).getByLabelText("Status")).toHaveValue("active");
    expect(within(form).getByLabelText("Show on entcornell.com")).not.toBeChecked();
    expect(within(form).getByLabelText("Show on entcornell.com")).toHaveAccessibleDescription(
      /names of its founders.*unticking it, show there within a few minutes/,
    );
    expect(within(form).getByLabelText("Show on entcornell.com")).toBeEnabled();
    // Status says acquired or closed, so the stages stop before them.
    const stage = within(form).getByLabelText("Stage");
    expect(
      within(stage)
        .getAllByRole("option")
        .map((o) => o.textContent),
    ).toEqual(["Not set", "Idea", "Building", "Launched", "Revenue", "Funded"]);
    await user.selectOptions(stage, "Building");
    await user.click(within(form).getByRole("button", { name: "+ eLab" }));
    await user.type(within(form).getByLabelText("Find a brother"), "sam");
    await user.click(within(form).getByRole("button", { name: "+ Sam Sample" }));
    await user.type(within(form).getByLabelText("Website"), "greenloop.example.com");
    await user.click(within(form).getByRole("button", { name: "Save" }));

    await waitFor(() => expect(calls(fetch, "POST ventures")).toHaveLength(1));
    expect(JSON.parse(calls(fetch, "POST ventures")[0][1].body)).toEqual({
      name: "Greenloop",
      website: "https://greenloop.example.com",
      sectors: ["Climate", "Consumer goods", "B2B"],
      status: "active",
      stage: "building",
      founderIds: ["p_patexample", "p_samexample"],
      programs: ["eLab"],
    });
    // The list loads again and the form closes.
    await waitFor(() => expect(calls(fetch, "GET bootstrap")).toHaveLength(2));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  });

  it("sends only what changed with the version, and shows the API's field errors", async () => {
    const { user, fetch } = open("/portal/ventures", ADMIN, {
      "PATCH ventures/v_ledgerly00": json(
        {
          error: {
            code: "invalid",
            message: "Check the fields.",
            fields: { sectors: "unknown field" },
          },
        },
        400,
      ),
    });
    await user.click(await screen.findByRole("button", { name: "Edit Ledgerly" }));
    const form = screen.getByRole("dialog", { name: "Edit Ledgerly" });
    expect(within(form).getByLabelText("Name")).toHaveValue("Ledgerly");
    // An edit starts from what is saved: Ledgerly is not on the public page.
    expect(within(form).getByLabelText("Show on entcornell.com")).not.toBeChecked();
    expect(within(form).getByLabelText("Stage")).toHaveValue("");
    const sectors = within(form).getByRole("group", { name: "Sectors" });
    expect(within(sectors).getByRole("button", { name: /Fintech/ })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    await user.click(within(sectors).getByRole("button", { name: "AI" }));
    await user.clear(within(form).getByLabelText("One-liner"));
    await user.type(within(form).getByLabelText("One-liner"), "Books for clubs.");
    await user.click(within(form).getByRole("button", { name: "Save" }));

    expect(await within(form).findByText("Unknown field.")).toBeInTheDocument();
    expect(within(form).getByRole("alert")).toHaveTextContent("Check the fields.");
    const [[, init]] = calls(fetch, "PATCH ventures/v_ledgerly00");
    expect(init.headers["If-Match"]).toBe("4");
    expect(JSON.parse(init.body)).toEqual({
      tagline: "Books for clubs.",
      sectors: ["Fintech", "B2B", "AI"],
    });
  });

  it("edits a venture's stage and takes it off the public page", async () => {
    const { user, fetch } = open("/portal/ventures", MEMBER, {
      "PATCH ventures/v_brightpth0": { item: {} },
    });
    await user.click(await screen.findByRole("button", { name: "Edit Brightpath" }));
    const form = screen.getByRole("dialog", { name: "Edit Brightpath" });
    expect(within(form).getByLabelText("Status")).toHaveValue("acquired");
    expect(within(form).getByLabelText("Stage")).toHaveValue("launched");
    const onSite = within(form).getByLabelText("Show on entcornell.com");
    expect(onSite).toBeChecked();
    await user.click(onSite);
    await user.selectOptions(within(form).getByLabelText("Stage"), "Revenue");
    await user.click(within(form).getByRole("button", { name: "Save" }));

    await waitFor(() => expect(calls(fetch, "PATCH ventures/v_brightpth0")).toHaveLength(1));
    const [[, init]] = calls(fetch, "PATCH ventures/v_brightpth0");
    expect(init.headers["If-Match"]).toBe("2");
    expect(JSON.parse(init.body)).toEqual({ stage: "revenue", showOnSite: false });
  });

  it("shows a venture's stage on its card", async () => {
    open("/portal/ventures", READER);
    const card = (await screen.findByRole("heading", { name: "Brightpath" })).closest("li");
    expect(within(card).getByText("Launched")).toBeInTheDocument();
  });

  it("uploads a logo before saving it", async () => {
    const { user, fetch } = open("/portal/ventures", MEMBER, {
      "POST photos": json({ photo: "upload:abcdefghijklmnopqrstuv" }, 201),
      "PATCH ventures/v_brightpth0": { item: {} },
    });
    await user.click(await screen.findByRole("button", { name: "Edit Brightpath" }));
    const form = screen.getByRole("dialog", { name: "Edit Brightpath" });
    const file = new File(["png"], "logo.png", { type: "image/png" });
    await user.upload(within(form).getByLabelText("Logo"), file);
    await within(form).findByRole("button", { name: "Remove logo" });
    const [[, upload]] = calls(fetch, "POST photos");
    expect(upload.headers["X-ENT-Portal"]).toBe("1");
    expect(upload.body).toBe(file);

    await user.click(within(form).getByRole("button", { name: "Save" }));
    await waitFor(() => expect(calls(fetch, "PATCH ventures/v_brightpth0")).toHaveLength(1));
    expect(JSON.parse(calls(fetch, "PATCH ventures/v_brightpth0")[0][1].body)).toEqual({
      logo: "upload:abcdefghijklmnopqrstuv",
    });
  });
  it("lets only an admin delete a venture from its edit form, after asking", async () => {
    let ventures = BOOTSTRAP.ventures;
    const { user, fetch } = open("/portal/ventures", ADMIN, {
      "GET bootstrap": () => forViewer(ADMIN, { ...BOOTSTRAP, ventures }),
      "DELETE ventures/v_brightpth0": () => {
        ventures = ventures.filter((venture) => venture.id !== "v_brightpth0");
        return { ok: true };
      },
    });
    await user.click(await screen.findByRole("button", { name: "Add your venture" }));
    const added = screen.getByRole("dialog", { name: "Add your venture" });
    expect(within(added).queryByRole("button", { name: "Delete" })).not.toBeInTheDocument();
    await user.click(within(added).getByRole("button", { name: "Cancel" }));

    await user.click(screen.getByRole("button", { name: "Edit Brightpath" }));
    const form = screen.getByRole("dialog", { name: "Edit Brightpath" });
    await user.click(within(form).getByRole("button", { name: "Delete" }));
    const question = within(form).getByRole("group", {
      name: "Delete Brightpath? An admin can restore it from Admin, Deleted.",
    });
    await user.click(within(question).getByRole("button", { name: "Yes, delete" }));

    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(shownVentures()).toEqual(["Ledgerly"]);
    expect(screen.getByRole("button", { name: "Add your venture" })).toHaveFocus();
    expect(calls(fetch, "DELETE ventures/v_brightpth0")).toHaveLength(1);
  });

  it("shows no Delete button to a member editing a venture", async () => {
    const { user } = open("/portal/ventures", MEMBER);
    await user.click(await screen.findByRole("button", { name: "Edit Brightpath" }));
    const form = screen.getByRole("dialog", { name: "Edit Brightpath" });
    expect(within(form).queryByRole("button", { name: "Delete" })).not.toBeInTheDocument();
  });
});

describe("Venture ownership", () => {
  // A venture nobody in ENT founded yet, which any member may claim.
  const UNCLAIMED = {
    id: "v_tidetable0",
    name: "Tide & Table",
    tagline: "Supper clubs by the lake.",
    founderIds: [],
    otherFounders: "Jordan Roe",
    createdAt: "2026-02-01T00:00:00Z",
    version: 7,
  };
  const withVentures = (session, ...extra) =>
    forViewer(session, { ...BOOTSTRAP, ventures: [...BOOTSTRAP.ventures, ...extra] });
  const forbidden = (fields) =>
    json(
      {
        error: {
          code: "forbidden",
          message: fields
            ? "Only a founder can show a venture on entcornell.com. Add yourself as a founder first."
            : "Only this venture's founders or an admin can change it.",
          ...(fields && { fields }),
        },
      },
      403,
    );
  const onSite = (form) => within(form).getByLabelText("Show on entcornell.com");
  const editForm = async (user, name) => {
    await user.click(await screen.findByRole("button", { name: `Edit ${name}` }));
    return screen.getByRole("dialog", { name: `Edit ${name}` });
  };

  it("shows Edit only where the API says the viewer may change the venture", async () => {
    open("/portal/ventures", MEMBER, { "GET bootstrap": withVentures(MEMBER, UNCLAIMED) });
    await screen.findByRole("heading", { name: "Ledgerly" });
    // Pat founded Brightpath, nobody founded Tide & Table, and Ledgerly is Sam's.
    expect(screen.getAllByRole("button", { name: /^Edit / }).map((b) => b.textContent)).toEqual([
      "Edit",
      "Edit",
    ]);
    expect(screen.getByRole("button", { name: "Edit Brightpath" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Edit Tide & Table" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Edit Ledgerly" })).not.toBeInTheDocument();
  });

  it("gives admins Edit on every venture", async () => {
    open("/portal/ventures", ADMIN);
    expect(await screen.findByRole("button", { name: "Edit Ledgerly" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Edit Brightpath" })).toBeInTheDocument();
  });

  it("hides Edit from a member when the API sends no canEdit", async () => {
    open("/portal/ventures", MEMBER, { "GET bootstrap": BOOTSTRAP });
    await screen.findByRole("heading", { name: "Brightpath" });
    expect(screen.queryByRole("button", { name: /^Edit/ })).not.toBeInTheDocument();
  });

  it("lets a member claim a venture and show it once they are a founder", async () => {
    const { user, fetch } = open("/portal/ventures", MEMBER, {
      "GET bootstrap": withVentures(MEMBER, UNCLAIMED),
      "PATCH ventures/v_tidetable0": { item: {} },
    });
    const form = await editForm(user, "Tide & Table");
    expect(onSite(form)).toBeDisabled();
    expect(onSite(form)).toHaveAccessibleDescription(
      /Add yourself as a founder to show this on entcornell\.com\./,
    );

    await user.type(within(form).getByLabelText("Find a brother"), "pat");
    await user.click(within(form).getByRole("button", { name: "+ Pat Example" }));
    expect(onSite(form)).toBeEnabled();
    expect(onSite(form)).not.toHaveAccessibleDescription(/Add yourself/);
    await user.click(onSite(form));
    await user.click(within(form).getByRole("button", { name: "Save" }));

    // Pat is among the founders, so nothing to confirm.
    await waitFor(() => expect(calls(fetch, "PATCH ventures/v_tidetable0")).toHaveLength(1));
    const [[, init]] = calls(fetch, "PATCH ventures/v_tidetable0");
    expect(init.headers["If-Match"]).toBe("7");
    expect(JSON.parse(init.body)).toEqual({ founderIds: ["p_patexample"], showOnSite: true });
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  });

  it("unticks a shown venture when the writer removes themself, and says why", async () => {
    const { user, fetch } = open("/portal/ventures", MEMBER, {
      "PATCH ventures/v_brightpth0": { item: {} },
    });
    const form = await editForm(user, "Brightpath");
    expect(onSite(form)).toBeChecked();
    await user.click(within(form).getByRole("button", { name: "Remove Pat Example" }));
    expect(onSite(form)).not.toBeChecked();
    expect(onSite(form)).toBeDisabled();
    expect(onSite(form)).toHaveAccessibleDescription(
      /Unticked: only a venture's founders can show it on entcornell\.com\. Add yourself back/,
    );

    // Adding themself back lets them tick it again, but doesn't tick it for them.
    await user.type(within(form).getByLabelText("Find a brother"), "pat");
    await user.click(within(form).getByRole("button", { name: "+ Pat Example" }));
    expect(onSite(form)).toBeEnabled();
    expect(onSite(form)).not.toBeChecked();
    await user.click(onSite(form));
    expect(onSite(form)).not.toHaveAccessibleDescription(/Unticked/);
    await user.click(within(form).getByRole("button", { name: "Save" }));
    // Founders and the box are as saved: nothing changed, so nothing is sent.
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(calls(fetch, "PATCH ventures/v_brightpth0")).toHaveLength(0);
  });

  it("asks before saving founders that leave the writer out", async () => {
    const { user, fetch } = open("/portal/ventures", MEMBER, {
      "PATCH ventures/v_brightpth0": { item: {} },
    });
    const form = await editForm(user, "Brightpath");
    await user.click(within(form).getByRole("button", { name: "Remove Pat Example" }));
    await user.type(within(form).getByLabelText("Find a brother"), "sam");
    await user.click(within(form).getByRole("button", { name: "+ Sam Sample" }));
    await user.click(within(form).getByRole("button", { name: "Save" }));

    const question = within(form).getByRole("group", {
      name: "You are not among the founders. Save anyway?",
    });
    expect(question).toHaveTextContent(
      "Once saved, only Sam Sample and the portal's admins can change this venture",
    );
    expect(within(question).getByRole("button", { name: "Keep editing" })).toHaveFocus();
    expect(calls(fetch, "PATCH ventures/v_brightpth0")).toHaveLength(0);
    await user.click(within(question).getByRole("button", { name: "Keep editing" }));
    expect(within(form).queryByRole("group", { name: /not among the founders/ })).toBeNull();

    await user.click(within(form).getByRole("button", { name: "Save" }));
    await user.click(within(form).getByRole("button", { name: "Yes, save" }));
    await waitFor(() => expect(calls(fetch, "PATCH ventures/v_brightpth0")).toHaveLength(1));
    const body = JSON.parse(calls(fetch, "PATCH ventures/v_brightpth0")[0][1].body);
    expect(body).toEqual({ founderIds: ["p_samexample"], showOnSite: false });
    expect(body).not.toHaveProperty("canEdit");
  });

  it("asks a member who adds a venture for someone else, but never an admin", async () => {
    const { user, fetch } = open("/portal/ventures", MEMBER, {
      "POST ventures": { item: { id: "v_newventur0" } },
    });
    await user.click(await screen.findByRole("button", { name: "Add your venture" }));
    const form = screen.getByRole("dialog", { name: "Add your venture" });
    await user.type(within(form).getByLabelText("Name"), "Greenloop");
    await user.click(within(form).getByRole("button", { name: "Remove Pat Example" }));
    // With no founders the box can't be ticked, and nobody is handed the venture.
    expect(onSite(form)).toBeDisabled();
    await user.type(within(form).getByLabelText("Find a brother"), "sam");
    await user.click(within(form).getByRole("button", { name: "+ Sam Sample" }));
    await user.click(within(form).getByRole("button", { name: "Save" }));
    await user.click(within(form).getByRole("button", { name: "Yes, save" }));
    await waitFor(() => expect(calls(fetch, "POST ventures")).toHaveLength(1));
    expect(JSON.parse(calls(fetch, "POST ventures")[0][1].body)).toMatchObject({
      name: "Greenloop",
      founderIds: ["p_samexample"],
    });
  });

  it("lets an admin show any venture and save others' founders without asking", async () => {
    const { user, fetch } = open("/portal/ventures", ADMIN, {
      "PATCH ventures/v_ledgerly00": { item: {} },
    });
    const form = await editForm(user, "Ledgerly");
    expect(onSite(form)).toBeEnabled();
    await user.click(onSite(form));
    await user.click(within(form).getByRole("button", { name: "Save" }));
    await waitFor(() => expect(calls(fetch, "PATCH ventures/v_ledgerly00")).toHaveLength(1));
    expect(JSON.parse(calls(fetch, "PATCH ventures/v_ledgerly00")[0][1].body)).toEqual({
      showOnSite: true,
    });
  });

  it("asks to untick a shown venture the writer did not found before saving", async () => {
    const shown = { ...UNCLAIMED, showOnSite: true };
    const { user, fetch } = open("/portal/ventures", MEMBER, {
      "GET bootstrap": withVentures(MEMBER, shown),
      "PATCH ventures/v_tidetable0": { item: {} },
    });
    const form = await editForm(user, "Tide & Table");
    // Ticked, so it can be unticked, with the reason it has to be.
    expect(onSite(form)).toBeEnabled();
    expect(onSite(form)).toHaveAccessibleDescription(/Add yourself as a founder/);
    await user.type(within(form).getByLabelText("One-liner"), " Since 2026.");
    await user.click(within(form).getByRole("button", { name: "Save" }));
    expect(calls(fetch, "PATCH ventures/v_tidetable0")).toHaveLength(0);
    expect(onSite(form)).toHaveAttribute("aria-invalid", "true");
    expect(onSite(form)).toHaveFocus();

    await user.click(onSite(form));
    await user.click(within(form).getByRole("button", { name: "Save" }));
    await waitFor(() => expect(calls(fetch, "PATCH ventures/v_tidetable0")).toHaveLength(1));
    expect(JSON.parse(calls(fetch, "PATCH ventures/v_tidetable0")[0][1].body)).toEqual({
      tagline: "Supper clubs by the lake. Since 2026.",
      showOnSite: false,
    });
  });

  it("warns about a name another venture has before saving", async () => {
    const { user, fetch } = open("/portal/ventures", MEMBER);
    await user.click(await screen.findByRole("button", { name: "Add your venture" }));
    const form = screen.getByRole("dialog", { name: "Add your venture" });
    const name = within(form).getByLabelText("Name");
    await user.type(name, "LEDGER-LY");
    await user.click(within(form).getByRole("button", { name: "Save" }));
    expect(name).toHaveAccessibleDescription(
      "A venture with that name is already in the portal. Edit that one instead.",
    );
    expect(name).toHaveFocus();

    await user.clear(name);
    await user.type(name, "!!!");
    await user.click(within(form).getByRole("button", { name: "Save" }));
    expect(name).toHaveAccessibleDescription("Needs a letter or a digit.");
    expect(calls(fetch, "POST ventures")).toHaveLength(0);
  });

  it("keeps a venture's own name without calling it a clash", async () => {
    const { user, fetch } = open("/portal/ventures", MEMBER, {
      "PATCH ventures/v_brightpth0": { item: {} },
    });
    const form = await editForm(user, "Brightpath");
    await user.clear(within(form).getByLabelText("Name"));
    await user.type(within(form).getByLabelText("Name"), "Bright Path");
    await user.click(within(form).getByRole("button", { name: "Save" }));
    await waitFor(() => expect(calls(fetch, "PATCH ventures/v_brightpth0")).toHaveLength(1));
  });

  it("shows the API's name clash under the name, apart from a version conflict", async () => {
    const { user } = open("/portal/ventures", MEMBER, {
      "POST ventures": json(
        {
          error: {
            code: "conflict",
            message: "A venture with that name is already listed.",
            fields: { name: "already listed" },
          },
        },
        409,
      ),
    });
    await user.click(await screen.findByRole("button", { name: "Add your venture" }));
    const form = screen.getByRole("dialog", { name: "Add your venture" });
    await user.type(within(form).getByLabelText("Name"), "Fresh Idea");
    await user.click(within(form).getByRole("button", { name: "Save" }));
    expect(
      await within(form).findByText(
        "A venture with that name is already in the portal. Edit that one instead.",
      ),
    ).toBeInTheDocument();
    expect(within(form).getByLabelText("Name")).toHaveAttribute("aria-invalid", "true");
    expect(within(form).getByRole("alert")).toHaveTextContent(
      "A venture with that name is already listed.",
    );
  });

  it("shows the founders-only refusal and reloads who may edit", async () => {
    const { user, fetch } = open("/portal/ventures", MEMBER, {
      "PATCH ventures/v_brightpth0": forbidden(),
    });
    const form = await editForm(user, "Brightpath");
    await user.type(within(form).getByLabelText("One-liner"), "!");
    await user.click(within(form).getByRole("button", { name: "Save" }));
    expect(await within(form).findByRole("alert")).toHaveTextContent(
      "Only this venture's founders or an admin can change it.",
    );
    await waitFor(() => expect(calls(fetch, "GET bootstrap")).toHaveLength(2));
  });

  it("shows the API's refusal to show a venture under the box", async () => {
    const { user } = open("/portal/ventures", MEMBER, {
      "PATCH ventures/v_brightpth0": forbidden({ showOnSite: "founders only" }),
    });
    const form = await editForm(user, "Brightpath");
    await user.type(within(form).getByLabelText("One-liner"), "!");
    await user.click(within(form).getByRole("button", { name: "Save" }));
    expect(await within(form).findByRole("alert")).toHaveTextContent(
      "Only a founder can show a venture on entcornell.com.",
    );
    expect(onSite(form)).toHaveAttribute("aria-invalid", "true");
    expect(onSite(form)).toHaveAccessibleDescription(
      /Add yourself as a founder to show this on entcornell\.com\./,
    );
  });

  it("reloads after a version conflict and saves again with the new version", async () => {
    let version = 2;
    let tries = 0;
    const { user, fetch } = open("/portal/ventures", MEMBER, {
      "GET bootstrap": () =>
        forViewer(MEMBER, {
          ...BOOTSTRAP,
          ventures: BOOTSTRAP.ventures.map((v) =>
            v.id === "v_brightpth0" ? { ...v, version } : v,
          ),
        }),
      "PATCH ventures/v_brightpth0": () => {
        tries += 1;
        if (tries > 1) return { item: {} };
        version = 3;
        return json({ error: { code: "version_conflict", message: "Changed meanwhile." } }, 409);
      },
    });
    const form = await editForm(user, "Brightpath");
    await user.type(within(form).getByLabelText("One-liner"), "!");
    await user.click(within(form).getByRole("button", { name: "Save" }));
    expect(await within(form).findByRole("alert")).toHaveTextContent(
      "Someone saved this venture while you were editing.",
    );
    // Not a name clash.
    expect(within(form).getByLabelText("Name")).toHaveAttribute("aria-invalid", "false");
    await waitFor(() => expect(calls(fetch, "GET bootstrap")).toHaveLength(2));
    await user.click(within(form).getByRole("button", { name: "Save" }));
    await waitFor(() => expect(calls(fetch, "PATCH ventures/v_brightpth0")).toHaveLength(2));
    const [, [, retry]] = calls(fetch, "PATCH ventures/v_brightpth0");
    expect(retry.headers["If-Match"]).toBe("3");
    expect(JSON.parse(retry.body)).toEqual({ tagline: "Study plans that adapt.!" });
  });
});

// An admin approves a venture before it shows on entcornell.com (siteApproved, from the API). A
// member's change to an approved venture's founders or name (but for case and spacing) sends it
// back to an admin.
describe("Approval for entcornell.com", () => {
  const APPROVED = { siteApproved: true, siteApprovedAt: "2026-12-01T12:00:00.000Z" };
  // Brightpath (Pat's, on show) as approved, or not, and Ledgerly (Sam's, not on show).
  const withBrightpath = (session, extra) =>
    forViewer(session, {
      ...BOOTSTRAP,
      ventures: BOOTSTRAP.ventures.map((v) => (v.id === "v_brightpth0" ? { ...v, ...extra } : v)),
    });
  const editForm = async (user, name) => {
    await user.click(await screen.findByRole("button", { name: `Edit ${name}` }));
    return screen.getByRole("dialog", { name: `Edit ${name}` });
  };
  const BACK_TO_ADMIN = /once saved it goes back to an admin/;
  const card = async (name) => (await screen.findByRole("heading", { name })).closest("li");

  it("says an approved venture shows on entcornell.com, and that an admin checks it", async () => {
    const { user } = open("/portal/ventures", MEMBER, {
      "GET bootstrap": withBrightpath(MEMBER, APPROVED),
    });
    const form = await editForm(user, "Brightpath");
    expect(within(form).getByText("Showing on entcornell.com.")).toBeInTheDocument();
    expect(within(form).getByLabelText("Show on entcornell.com")).toHaveAccessibleDescription(
      /An admin checks a venture before it first shows there, and again after its name, founders or logo change\./,
    );
    // Only admins get the approval box.
    expect(within(form).queryByLabelText("Approved for entcornell.com")).not.toBeInTheDocument();
  });

  it("says a ticked venture waits for an admin until one approves it", async () => {
    const { user } = open("/portal/ventures", MEMBER);
    const form = await editForm(user, "Brightpath");
    expect(
      within(form).getByText("Waiting for an admin to check it before it shows on entcornell.com."),
    ).toBeInTheDocument();
  });

  it("says a venture nobody ticked is not shown", async () => {
    const { user } = open("/portal/ventures", ADMIN);
    const form = await editForm(user, "Ledgerly");
    expect(within(form).getByText("Not shown on entcornell.com.")).toBeInTheDocument();
  });

  it("warns a member before a save that changes an approved venture's founders or name", async () => {
    const { user, fetch } = open("/portal/ventures", MEMBER, {
      "GET bootstrap": withBrightpath(MEMBER, APPROVED),
      "PATCH ventures/v_brightpth0": { item: {} },
    });
    const form = await editForm(user, "Brightpath");
    const name = within(form).getByLabelText("Name");
    // Other changes, and a rename of case or spacing, keep the approval.
    await user.type(within(form).getByLabelText("One-liner"), " Fast.");
    await user.clear(name);
    await user.type(name, " BRIGHTPATH ");
    expect(within(form).queryByText(BACK_TO_ADMIN)).not.toBeInTheDocument();

    // Any other rename sends it back, punctuation, accents and emoji included.
    for (const renamed of ["Brightpath Two", "Bright-path", "Brightpáth", "Brightpath \u2728"]) {
      await user.clear(name);
      await user.type(name, renamed);
      expect([renamed, within(form).queryByText(BACK_TO_ADMIN)]).toEqual([
        renamed,
        expect.anything(),
      ]);
    }
    await user.clear(name);
    await user.type(name, "Brightpath");
    expect(within(form).queryByText(BACK_TO_ADMIN)).not.toBeInTheDocument();

    await user.type(within(form).getByLabelText("Find a brother"), "sam");
    await user.click(within(form).getByRole("button", { name: "+ Sam Sample" }));
    expect(within(form).getByText(BACK_TO_ADMIN)).toBeInTheDocument();
    await user.click(within(form).getByRole("button", { name: "Save" }));
    await waitFor(() => expect(calls(fetch, "PATCH ventures/v_brightpth0")).toHaveLength(1));
    // The approval is the server's to clear: the member never sends it.
    expect(JSON.parse(calls(fetch, "PATCH ventures/v_brightpth0")[0][1].body)).toEqual({
      tagline: "Study plans that adapt. Fast.",
      founderIds: ["p_patexample", "p_samexample"],
    });
  });

  it("gives admins an approval box that sends siteApproved only when they change it", async () => {
    const { user, fetch } = open("/portal/ventures", ADMIN, {
      "PATCH ventures/v_brightpth0": { item: {} },
    });
    const form = await editForm(user, "Brightpath");
    const approved = within(form).getByLabelText("Approved for entcornell.com");
    expect(approved).not.toBeChecked();
    // An admin's own change to the founders never sends a venture back.
    await user.type(within(form).getByLabelText("Find a brother"), "sam");
    await user.click(within(form).getByRole("button", { name: "+ Sam Sample" }));
    expect(within(form).queryByText(BACK_TO_ADMIN)).not.toBeInTheDocument();
    await user.click(approved);
    await user.click(within(form).getByRole("button", { name: "Save" }));
    await waitFor(() => expect(calls(fetch, "PATCH ventures/v_brightpth0")).toHaveLength(1));
    expect(JSON.parse(calls(fetch, "PATCH ventures/v_brightpth0")[0][1].body)).toEqual({
      founderIds: ["p_patexample", "p_samexample"],
      siteApproved: true,
    });
  });

  it("warns a member before a save that changes an approved venture's other founders", async () => {
    const { user } = open("/portal/ventures", MEMBER, {
      "GET bootstrap": withBrightpath(MEMBER, { ...APPROVED, otherFounders: "A Friend" }),
    });
    const form = await editForm(user, "Brightpath");
    const others = within(form).getByLabelText("Other founders");
    await user.clear(others);
    await user.type(others, "a FRIEND");
    expect(within(form).queryByText(BACK_TO_ADMIN)).not.toBeInTheDocument();
    await user.type(others, " and Someone Else");
    expect(within(form).getByText(BACK_TO_ADMIN)).toBeInTheDocument();
  });

  it("moves an admin's form onto the venture as saved after a conflict, and drops a pending approval", async () => {
    let saved = { name: "Brightpath", version: 2 };
    const { user, fetch } = open("/portal/ventures", ADMIN, {
      "GET bootstrap": () => withBrightpath(ADMIN, saved),
      "PATCH ventures/v_brightpth0": (init) => {
        if (init.headers["If-Match"] === "2") {
          // A founder renamed it to a lookalike while the admin was checking it.
          saved = { name: "Brightpath0", version: 3 };
          return json({ error: { code: "version_conflict", message: "Changed meanwhile." } }, 409);
        }
        return { item: {} };
      },
    });
    const form = await editForm(user, "Brightpath");
    await user.type(within(form).getByLabelText("One-liner"), "!");
    await user.click(within(form).getByLabelText("Approved for entcornell.com"));
    await user.click(within(form).getByRole("button", { name: "Save" }));
    const dialog = await screen.findByRole("dialog", { name: "Edit Brightpath0" });
    await waitFor(() => expect(within(dialog).getByLabelText("Name")).toHaveValue("Brightpath0"));
    expect(within(dialog).getByLabelText("Approved for entcornell.com")).not.toBeChecked();
    expect(within(dialog).getByRole("alert")).toHaveTextContent(
      "changed: Name. The form now shows their version of the fields you hadn't changed, and keeps yours. Check it as it is now and set Approved for entcornell.com again before you save.",
    );
    // Saving now sends the admin's own edit only, on the new version.
    await user.click(within(dialog).getByRole("button", { name: "Save" }));
    await waitFor(() => expect(calls(fetch, "PATCH ventures/v_brightpth0")).toHaveLength(2));
    const [, [, retry]] = calls(fetch, "PATCH ventures/v_brightpth0");
    expect(retry.headers["If-Match"]).toBe("3");
    expect(JSON.parse(retry.body)).toEqual({ tagline: "Study plans that adapt.!" });
  });

  it("stops a member's Save once a refusal shows the venture is no longer theirs", async () => {
    let founders = ["p_patexample"];
    const { user, fetch } = open("/portal/ventures", MEMBER, {
      "GET bootstrap": () =>
        withBrightpath(MEMBER, { founderIds: founders, version: founders.length ? 2 : 3 }),
      "PATCH ventures/v_brightpth0": () => {
        founders = ["p_samexample"];
        return json(
          {
            error: {
              code: "forbidden",
              message: "Only this venture's founders or an admin can change it.",
            },
          },
          403,
        );
      },
    });
    const form = await editForm(user, "Brightpath");
    await user.type(within(form).getByLabelText("One-liner"), "!");
    await user.click(within(form).getByRole("button", { name: "Save" }));
    await waitFor(() => expect(within(form).getByRole("button", { name: "Save" })).toBeDisabled());
    expect(within(form).getByRole("alert")).toHaveTextContent(
      "You can't change this venture any more",
    );
    expect(calls(fetch, "PATCH ventures/v_brightpth0")).toHaveLength(1);
  });

  it("picks the first match when Enter is pressed in the founder search, without saving", async () => {
    const { user, fetch } = open("/portal/ventures", MEMBER);
    const form = await editForm(user, "Brightpath");
    await user.type(within(form).getByLabelText("Find a brother"), "sam{Enter}");
    expect(within(form).getByRole("button", { name: "Remove Sam Sample" })).toBeInTheDocument();
    expect(screen.getByRole("dialog", { name: "Edit Brightpath" })).toBeInTheDocument();
    expect(calls(fetch, "PATCH ventures/v_brightpth0")).toHaveLength(0);
  });

  it("marks a venture's place on the site on its card, for its founders and admins", async () => {
    open("/portal/ventures", MEMBER, { "GET bootstrap": withBrightpath(MEMBER, APPROVED) });
    expect(within(await card("Brightpath")).getByText("On entcornell.com")).toBeInTheDocument();
    // Ledgerly isn't Pat's.
    expect(within(await card("Ledgerly")).queryByText(/entcornell|approval/)).toBeNull();

    cleanup();
    open("/portal/ventures", ADMIN);
    expect(within(await card("Brightpath")).getByText("Waiting for approval")).toBeInTheDocument();

    cleanup();
    open("/portal/ventures", READER);
    expect(within(await card("Brightpath")).queryByText(/entcornell|approval/)).toBeNull();
  });
});
