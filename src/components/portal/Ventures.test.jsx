import { render, screen, waitFor, within } from "@testing-library/react";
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

function open(path, session, routes = {}) {
  const fetch = vi.fn(async (url, init = {}) => {
    const key = `${init.method ?? "GET"} ${url.replace("/api/portal/", "").split("?")[0]}`;
    const answer = { "GET auth/session": session, "GET bootstrap": BOOTSTRAP, ...routes }[key];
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
      /names of its founders.*few minutes.*listed before the portal/,
    );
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
    const { user, fetch } = open("/portal/ventures", MEMBER, {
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
      "GET bootstrap": () => ({ ...BOOTSTRAP, ventures }),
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
