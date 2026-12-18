import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import App from "../../App";

// A fake portal API. Every name, id and company here is made up: the repository is public.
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
const MEMBER = {
  ...READER,
  kind: "account",
  role: "member",
  status: "active",
  account: { id: "a_testaccount", personId: "p_patexample", role: "member", status: "active" },
};
const ADMIN = {
  ...MEMBER,
  role: "admin",
  account: { ...MEMBER.account, role: "admin" },
};

const person = (id, name) => ({ id, name, status: "active", version: 1 });
const PEOPLE = [
  person("p_patexample", "Pat Example"),
  person("p_samexample", "Sam Sample"),
  person("p_lee0000000", "Lee Placeholder"),
];
const CONTACTS = [
  {
    id: "c_alexvc0000",
    name: "Alex Investor",
    title: "Partner",
    organization: "Fake Fund",
    category: "investor",
    tags: ["Fintech", "AI"],
    ownerIds: ["p_samexample"],
    warmth: "warm",
    notes: "Likes seed rounds.",
    version: 1,
  },
  {
    id: "c_jordanop00",
    name: "Jordan Builder",
    title: "VP Product",
    organization: "Sample Labs",
    category: "operator",
    tags: ["Biotech"],
    ownerIds: [],
    version: 1,
  },
  {
    id: "c_rileyprof",
    name: "Riley Teacher",
    title: "Professor",
    organization: "Example University",
    category: "faculty",
    tags: [],
    version: 1,
  },
];
const INTERACTIONS = [
  {
    id: "i_old0000000",
    date: "2025-03-10",
    type: "speaker",
    title: "Spring speaker night",
    contactIds: ["c_alexvc0000"],
    personIds: ["p_patexample"],
    summary: "Talked about first checks.",
    version: 1,
  },
  {
    id: "i_new0000000",
    date: "2026-11-02",
    type: "coffee_chat",
    title: "Coffee in Collegetown",
    contactIds: ["c_alexvc0000", "c_jordanop00"],
    personIds: ["p_lee0000000"],
    outcome: "Intro to a portfolio founder.",
  },
  {
    id: "i_noone00000",
    date: "2026-10-01",
    type: "trek",
    title: "Trek to Placeholder Inc",
    organization: "Placeholder Inc",
    contactIds: [],
    personIds: ["p_samexample"],
  },
];
const bootstrap = (extra = {}) => ({
  people: PEOPLE,
  ventures: [],
  contacts: CONTACTS,
  interactions: INTERACTIONS,
  competitions: [],
  resources: [],
  classes: [],
  ...extra,
});

const json = (body, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });

function mockApi(routes) {
  const fetch = vi.fn(async (url, init = {}) => {
    const path = url.replace("/api/portal/", "").split("?")[0];
    const answer = routes[`${init.method ?? "GET"} ${path}`];
    if (answer === undefined) return json({ error: { code: "not_found", message: "No." } }, 404);
    const result = typeof answer === "function" ? answer(init) : answer;
    return result instanceof Response ? result : json(result);
  });
  vi.stubGlobal("fetch", fetch);
  return fetch;
}
const callsTo = (fetch, key) =>
  fetch.mock.calls
    .filter(([url, init]) => `${init.method} ${url}` === key)
    .map(([, init]) => ({ body: JSON.parse(init.body ?? "null"), headers: init.headers }));
const sentBody = (fetch, key) => {
  const call = fetch.mock.calls.find(([url, init]) => `${init.method} ${url}` === key);
  return call && JSON.parse(call[1].body);
};

function open(session, routes = {}, path = "/portal/professionals") {
  const fetch = mockApi({ "GET auth/session": session, "GET bootstrap": bootstrap(), ...routes });
  window.history.pushState({}, "", path);
  render(<App />);
  return { fetch, user: userEvent.setup() };
}

const rows = () =>
  within(screen.getByRole("list", { name: "Professionals" }))
    .getAllByRole("listitem")
    .filter((item) => item.querySelector("summary"));
const names = () => rows().map((row) => row.querySelector(".portal-contact-name").textContent);

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("Professionals", () => {
  it("lists professionals by their latest interaction, newest first", async () => {
    open(READER);
    await screen.findByRole("heading", { name: "Professionals", level: 1 });
    expect(names()).toEqual(["Alex Investor", "Jordan Builder", "Riley Teacher"]);
    expect(screen.getByText("3 professionals")).toBeInTheDocument();

    const alex = rows()[0];
    const dates = within(alex)
      .getAllByRole("listitem")
      .map((item) => item.querySelector("time")?.textContent)
      .filter(Boolean);
    expect(dates).toEqual(["Nov 2, 2026", "Mar 10, 2025"]);
  });

  it("shows who knows them and opens a brother's profile", async () => {
    const { user } = open(READER);
    await screen.findByRole("heading", { name: "Professionals", level: 1 });
    await user.click(screen.getByText("Alex Investor"));
    const alex = rows()[0];
    const known = within(alex).getByText("Brothers who know them").nextElementSibling;
    expect(
      within(known)
        .getAllByRole("button")
        .map((b) => b.textContent),
    ).toEqual(["Sam Sample", "Lee Placeholder", "Pat Example"]);
    await user.click(within(known).getByRole("button", { name: "Sam Sample" }));
    expect(await screen.findByRole("dialog", { name: "Sam Sample" })).toBeInTheDocument();
  });

  it("searches by name, company and role, and filters by industry and brother", async () => {
    const { user } = open(READER);
    const search = await screen.findByRole("searchbox", { name: "Search professionals" });
    await user.type(search, "sample labs");
    expect(names()).toEqual(["Jordan Builder"]);
    await user.clear(search);
    await user.type(search, "professor");
    expect(names()).toEqual(["Riley Teacher"]);
    await user.click(screen.getByRole("button", { name: "Clear" }));

    await user.click(screen.getByRole("button", { name: "Filter" }));
    await user.selectOptions(screen.getByRole("combobox", { name: "Industry" }), "Biotech");
    expect(names()).toEqual(["Jordan Builder"]);
    await user.selectOptions(screen.getByRole("combobox", { name: "Industry" }), "");
    await user.selectOptions(screen.getByRole("combobox", { name: "Known by" }), "Pat Example");
    expect(names()).toEqual(["Alex Investor"]);
    await user.selectOptions(screen.getByRole("combobox", { name: "Known by" }), "");
    await user.selectOptions(screen.getByRole("combobox", { name: "Kind" }), "Faculty / staff");
    expect(names()).toEqual(["Riley Teacher"]);
  });

  it("opens the professional a link searches for", async () => {
    open(READER, {}, "/portal/professionals?q=Riley%20Teacher");
    await screen.findByRole("heading", { name: "Professionals", level: 1 });
    expect(names()).toEqual(["Riley Teacher"]);
    expect(rows()[0].querySelector("details").open).toBe(true);
  });

  it("shows every interaction on the timeline, newest first", async () => {
    const { user } = open(READER);
    await screen.findByRole("heading", { name: "Professionals", level: 1 });
    await user.click(screen.getByRole("button", { name: "Timeline" }));
    const titles = screen.getAllByRole("heading", { level: 4 }).map((h) => h.textContent);
    expect(titles).toEqual([
      "Coffee in Collegetown",
      "Trek to Placeholder Inc",
      "Spring speaker night",
    ]);
    expect(screen.getByText("Alex Investor, Jordan Builder")).toBeInTheDocument();
    await user.type(screen.getByRole("searchbox"), "placeholder inc");
    expect(screen.getAllByRole("heading", { level: 4 }).map((h) => h.textContent)).toEqual([
      "Trek to Placeholder Inc",
    ]);
  });

  it("asks the brother password to sign in before adding", async () => {
    open(READER);
    await screen.findByRole("heading", { name: "Professionals", level: 1 });
    expect(screen.queryByRole("button", { name: "Add a professional" })).not.toBeInTheDocument();
    expect(screen.getByText(/Sign in with Google to add/)).toBeInTheDocument();
  });

  it("adds a professional with the member as point of contact", async () => {
    const added = {
      id: "c_newone0000",
      name: "Casey Newperson",
      organization: "Made Up Corp",
      tags: ["Healthcare", "Deeptech"],
      ownerIds: ["p_patexample"],
      version: 1,
    };
    let contacts = CONTACTS;
    const { fetch, user } = open(MEMBER, {
      "GET bootstrap": () => bootstrap({ contacts }),
      "POST contacts": () => {
        contacts = [...CONTACTS, added];
        return json({ item: added }, 201);
      },
    });
    await user.click(await screen.findByRole("button", { name: "Add a professional" }));
    const form = screen.getByRole("dialog", { name: "Add a professional" });
    expect(within(form).getByText("Pat Example")).toBeInTheDocument();
    await user.type(within(form).getByLabelText(/Full name/), "Casey Newperson");
    await user.type(within(form).getByLabelText("Organization"), "Made Up Corp");
    await user.type(within(form).getByLabelText("Tags"), "Healthcare, Deeptech, healthcare");
    await user.selectOptions(within(form).getByLabelText("Category"), "Founder");
    await user.click(within(form).getByRole("button", { name: "Add" }));

    expect(await screen.findByText("Added Casey Newperson.")).toBeInTheDocument();
    expect(screen.queryByRole("dialog", { name: "Add a professional" })).not.toBeInTheDocument();
    expect(sentBody(fetch, "POST /api/portal/contacts")).toEqual({
      name: "Casey Newperson",
      organization: "Made Up Corp",
      category: "founder",
      tags: ["Healthcare", "Deeptech"],
      ownerIds: ["p_patexample"],
    });
    expect(names()).toContain("Casey Newperson");
  });

  it("logs an interaction for a professional with the member preselected", async () => {
    const { fetch, user } = open(MEMBER, {
      "POST interactions": (init) => json({ item: { id: "i_x", ...JSON.parse(init.body) } }, 201),
    });
    await user.click(await screen.findByText("Jordan Builder"));
    const jordan = rows().find((row) => row.textContent.includes("Jordan Builder"));
    await user.click(within(jordan).getByRole("button", { name: "Log an interaction" }));
    const form = screen.getByRole("dialog", { name: "Log an interaction" });
    expect(within(form).getByText("Jordan Builder")).toBeInTheDocument();
    expect(within(form).getByLabelText("Organization")).toHaveValue("Sample Labs");

    await user.selectOptions(within(form).getByLabelText(/Type/), "Coffee chat");
    await user.type(within(form).getByLabelText(/Title/), "Product chat");
    await user.selectOptions(within(form).getByLabelText("Add a brother"), "Sam Sample");
    await user.click(within(form).getByRole("button", { name: "Remove Pat Example" }));
    await user.type(within(form).getByLabelText("Links"), "https://example.com/a\n");
    await user.click(within(form).getByRole("button", { name: "Log it" }));

    expect(await screen.findByText('Logged "Product chat".')).toBeInTheDocument();
    const body = sentBody(fetch, "POST /api/portal/interactions");
    expect(body).toMatchObject({
      type: "coffee_chat",
      title: "Product chat",
      organization: "Sample Labs",
      contactIds: ["c_jordanop00"],
      personIds: ["p_samexample"],
      links: ["https://example.com/a"],
    });
    expect(body.date).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });

  it("shows the API's field errors and keeps the form open", async () => {
    const { user } = open(MEMBER, {
      "POST contacts": json(
        {
          error: {
            code: "invalid",
            message: "Some fields need a fix.",
            fields: { linkedin: "must be an http(s) URL" },
          },
        },
        400,
      ),
    });
    await user.click(await screen.findByRole("button", { name: "Add a professional" }));
    const form = screen.getByRole("dialog", { name: "Add a professional" });
    await user.type(within(form).getByLabelText(/Full name/), "Casey Newperson");
    await user.click(within(form).getByRole("button", { name: "Add" }));
    expect(
      await within(form).findByText("Use a link that starts with https://."),
    ).toBeInTheDocument();
    expect(within(form).getByLabelText("LinkedIn")).toHaveAttribute("aria-invalid", "true");
    expect(within(form).getByRole("alert")).toHaveTextContent("Check the fields marked below.");
  });

  it("says under the field what is missing, instead of the browser's bubble", async () => {
    const { fetch, user } = open(MEMBER, {
      "POST contacts": json(
        {
          error: {
            code: "invalid",
            message: "Some fields need a fix.",
            fields: { name: "required" },
          },
        },
        400,
      ),
    });
    await user.click(await screen.findByRole("button", { name: "Add a professional" }));
    const form = screen.getByRole("dialog", { name: "Add a professional" });
    expect(form.querySelector("form")).toHaveAttribute("novalidate");
    await user.click(within(form).getByRole("button", { name: "Add" }));
    expect(await within(form).findByText("This can't be empty.")).toBeInTheDocument();
    const name = within(form).getByLabelText(/Full name/);
    expect(name).toHaveAttribute("aria-invalid", "true");
    expect(name).toHaveFocus();
    expect(fetch.mock.calls.filter(([, init]) => init?.method === "POST")).toHaveLength(1);
  });

  it("links only plain emails and http(s) links", async () => {
    const odd = {
      ...CONTACTS[2],
      email: "judge@example.com?bcc=spy%40evil.example",
      website: "javascript:alert(1)",
      linkedin: "https://linkedin.example.com/in/riley",
    };
    const { user } = open(MEMBER, {
      "GET bootstrap": () => bootstrap({ contacts: [CONTACTS[0], CONTACTS[1], odd] }),
    });
    await user.click(await screen.findByText("Riley Teacher"));
    const row = rows().find((item) => item.textContent.includes("Riley Teacher"));
    expect(within(row).queryByRole("link", { name: "Email" })).toBeNull();
    expect(within(row).queryByRole("link", { name: "Website" })).toBeNull();
    expect(within(row).getByRole("link", { name: "LinkedIn" })).toHaveAttribute(
      "rel",
      "noopener noreferrer",
    );
  });

  it("hides Edit from the brother password", async () => {
    const { user } = open(READER);
    await user.click(await screen.findByText("Alex Investor"));
    expect(screen.queryByRole("button", { name: /^Edit/ })).not.toBeInTheDocument();
  });

  it("edits a professional, sending only what changed with the version", async () => {
    let contacts = CONTACTS;
    const { fetch, user } = open(MEMBER, {
      "GET bootstrap": () => bootstrap({ contacts }),
      "PATCH contacts/c_alexvc0000": (init) => {
        const item = { ...CONTACTS[0], ...JSON.parse(init.body), version: 2 };
        contacts = [item, ...CONTACTS.slice(1)];
        return { item };
      },
    });
    await user.click(await screen.findByText("Alex Investor"));
    await user.click(screen.getByRole("button", { name: "Edit Alex Investor" }));
    const form = screen.getByRole("dialog", { name: "Edit Alex Investor" });
    expect(within(form).getByLabelText(/Full name/)).toHaveValue("Alex Investor");
    expect(within(form).getByLabelText("Tags")).toHaveValue("Fintech, AI");
    expect(within(form).getByText("Sam Sample")).toBeInTheDocument();
    // Only admins delete.
    expect(within(form).queryByRole("button", { name: "Delete" })).not.toBeInTheDocument();

    await user.clear(within(form).getByLabelText("Title"));
    await user.type(within(form).getByLabelText("Title"), "Managing Partner");
    await user.clear(within(form).getByLabelText("Notes"));
    await user.type(within(form).getByLabelText("Tags"), ", ai, Climate");
    await user.click(within(form).getByRole("button", { name: "Save" }));

    expect(await screen.findByText("Saved Alex Investor.")).toBeInTheDocument();
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    const [patch] = callsTo(fetch, "PATCH /api/portal/contacts/c_alexvc0000");
    expect(patch.body).toEqual({
      title: "Managing Partner",
      notes: null,
      tags: ["Fintech", "AI", "Climate"],
    });
    expect(patch.headers["If-Match"]).toBe("1");
    expect(screen.getByText(/Managing Partner, Fake Fund/)).toBeInTheDocument();
    // Focus is back on the button that opened the form.
    expect(screen.getByRole("button", { name: "Edit Alex Investor" })).toHaveFocus();
  });

  it("gives focus back to the Edit button when the form is cancelled or closed", async () => {
    const { user } = open(MEMBER);
    await user.click(await screen.findByText("Alex Investor"));
    const edit = screen.getByRole("button", { name: "Edit Alex Investor" });
    for (const close of ["Cancel", "Close"]) {
      edit.focus();
      await user.keyboard("{Enter}");
      const form = screen.getByRole("dialog", { name: "Edit Alex Investor" });
      await user.click(within(form).getByRole("button", { name: close }));
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
      expect(edit).toHaveFocus();
    }
  });

  it("saves an interaction again after someone else saved it first", async () => {
    let interactions = INTERACTIONS;
    let tries = 0;
    const { fetch, user } = open(MEMBER, {
      "GET bootstrap": () => bootstrap({ interactions }),
      "PATCH interactions/i_old0000000": (init) => {
        if (tries++ === 0) {
          // Someone else changed the summary meanwhile.
          interactions = [
            { ...INTERACTIONS[0], summary: "Talked about first checks and SAFEs.", version: 2 },
            ...INTERACTIONS.slice(1),
          ];
          return json(
            { error: { code: "version_conflict", message: "This changed meanwhile." } },
            409,
          );
        }
        return { item: { ...interactions[0], ...JSON.parse(init.body), version: 3 } };
      },
    });
    await user.click(await screen.findByRole("button", { name: "Timeline" }));
    await user.click(screen.getByRole("button", { name: "Edit Spring speaker night" }));
    const form = screen.getByRole("dialog", { name: "Edit Spring speaker night" });
    expect(within(form).getByLabelText(/Date/)).toHaveValue("2025-03-10");
    expect(within(form).getByLabelText("What happened")).toHaveValue("Talked about first checks.");
    await user.type(within(form).getByLabelText("Outcome and follow-ups"), "Send the deck.");
    await user.click(within(form).getByRole("button", { name: "Save" }));

    expect(await within(form).findByRole("alert")).toHaveTextContent(
      "Someone saved this interaction while you were editing. Save again to keep your changes.",
    );
    expect(within(form).getByLabelText("Outcome and follow-ups")).toHaveValue("Send the deck.");
    await user.click(within(form).getByRole("button", { name: "Save" }));
    expect(await screen.findByText('Saved "Spring speaker night".')).toBeInTheDocument();

    const [first, second] = callsTo(fetch, "PATCH /api/portal/interactions/i_old0000000");
    expect(first.body).toEqual({ outcome: "Send the deck." });
    expect(first.headers["If-Match"]).toBe("1");
    expect(second.body).toEqual({ outcome: "Send the deck." });
    expect(second.headers["If-Match"]).toBe("2");
  });

  it("shows the API's field errors under the edited field", async () => {
    const { user } = open(MEMBER, {
      "PATCH interactions/i_old0000000": json(
        {
          error: {
            code: "invalid",
            message: "Some fields need a fix.",
            fields: { "links.0": "must be an http(s) URL" },
          },
        },
        400,
      ),
    });
    await user.click(await screen.findByRole("button", { name: "Timeline" }));
    await user.click(screen.getByRole("button", { name: "Edit Spring speaker night" }));
    const form = screen.getByRole("dialog", { name: "Edit Spring speaker night" });
    await user.type(within(form).getByLabelText("Links"), "not a link");
    await user.click(within(form).getByRole("button", { name: "Save" }));
    expect(
      await within(form).findByText("Use a link that starts with https://."),
    ).toBeInTheDocument();
    expect(within(form).getByLabelText("Links")).toHaveAccessibleDescription(
      "One link per line. Use a link that starts with https://.",
    );
  });

  it("lets an admin delete a professional after asking", async () => {
    let contacts = CONTACTS;
    let tries = 0;
    const { fetch, user } = open(ADMIN, {
      "GET bootstrap": () => bootstrap({ contacts }),
      "DELETE contacts/c_jordanop00": () => {
        if (tries++ === 0) {
          return json({ error: { code: "server_error", message: "Try that again." } }, 500);
        }
        contacts = CONTACTS.filter((contact) => contact.id !== "c_jordanop00");
        return { ok: true };
      },
    });
    await user.click(await screen.findByText("Jordan Builder"));
    await user.click(screen.getByRole("button", { name: "Edit Jordan Builder" }));
    const form = screen.getByRole("dialog", { name: "Edit Jordan Builder" });

    await user.click(within(form).getByRole("button", { name: "Delete" }));
    const question = within(form).getByRole("group", {
      name: "Delete Jordan Builder? An admin can restore it from Admin, Deleted.",
    });
    expect(within(question).getByRole("button", { name: "Cancel" })).toHaveFocus();
    await user.keyboard("{Escape}");
    expect(within(form).getByRole("button", { name: "Delete" })).toHaveFocus();
    expect(screen.getByRole("dialog", { name: "Edit Jordan Builder" })).toBeInTheDocument();

    await user.click(within(form).getByRole("button", { name: "Delete" }));
    await user.click(within(form).getByRole("button", { name: "Yes, delete" }));
    expect(await within(form).findByText("Try that again.")).toBeInTheDocument();
    await user.click(within(form).getByRole("button", { name: "Yes, delete" }));

    expect(await screen.findByText("Deleted Jordan Builder.")).toBeInTheDocument();
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(names()).toEqual(["Alex Investor", "Riley Teacher"]);
    expect(callsTo(fetch, "DELETE /api/portal/contacts/c_jordanop00")).toHaveLength(2);
    // Its Edit button is gone with it, so focus goes to the page's heading.
    expect(screen.getByRole("heading", { level: 1 })).toHaveFocus();
  });
});
