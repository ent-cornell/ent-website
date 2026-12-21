import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  MEMBER,
  PAT,
  READER,
  account,
  calls,
  fail,
  failGoogle,
  json,
  mockGoogle,
  open,
} from "../../test/memberApi";

// The Profile page, where a member changes everything about themselves. Their card on
// entcornell.com has its own tests (SiteProfile.test.jsx).
const ME = {
  account: account("active"),
  person: { ...PAT, currentCompany: "Made Up Corp", enrichedFields: ["currentCompany"] },
};

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  delete window.google;
});

describe("Profile", () => {
  it("opens with Edit profile, and doesn't offer to email yourself", async () => {
    open("/portal/profile", {
      "GET auth/session": MEMBER,
      "GET me": { ...ME, person: { ...ME.person, email: "pat@example.com" } },
    });
    const edit = await screen.findByRole("button", { name: "Edit profile" });
    const page = within(screen.getByRole("main"));
    const sections = page.getAllByRole("heading", { level: 3 });
    expect(sections.map((heading) => heading.textContent)).toEqual([
      "Photo",
      "Your details",
      "Contact email",
      "Your card on entcornell.com",
    ]);
    expect(edit.compareDocumentPosition(sections[0])).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
    expect(page.getByRole("link", { name: "LinkedIn" })).toBeInTheDocument();
    expect(page.queryByRole("link", { name: /^Email/ })).not.toBeInTheDocument();
    // Sign out is on Account, the last tab.
    expect(page.getByText(/^To sign out/)).toBeInTheDocument();
    expect(page.getByRole("link", { name: "Account" })).toHaveAttribute("href", "/portal/account");
  });

  it("asks a member to confirm what enrichment filled in", async () => {
    const reviewed = { ...ME.person, version: 4, enrichedFields: [] };
    const { user, fetch } = open("/portal/profile", {
      "GET auth/session": MEMBER,
      "GET me": ME,
      "POST me/review": { person: reviewed },
    });
    expect(await screen.findByText(/from public sources: Current company/)).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "It all looks right" }));
    expect(await screen.findByText("Thanks. Your profile is confirmed.")).toBeInTheDocument();
    expect(calls(fetch, "POST me/review")).toHaveLength(1);
    expect(screen.queryByText(/from public sources/)).not.toBeInTheDocument();
  });

  it("drops what an earlier message said once something else is saved", async () => {
    const { user } = open("/portal/profile", {
      "GET auth/session": MEMBER,
      "GET me": ME,
      "POST me/review": fail(500, "server_error", "Something went wrong. Try again."),
      "PATCH me/profile": (init) => ({
        person: { ...ME.person, ...JSON.parse(init.body), version: 4 },
      }),
    });
    await user.click(await screen.findByRole("button", { name: "It all looks right" }));
    expect(await screen.findByText("Something went wrong. Try again.")).toBeInTheDocument();
    const card = within(screen.getByRole("region", { name: "Your card on entcornell.com" }));
    await user.click(card.getByLabelText("Show my profile on entcornell.com"));
    await user.click(card.getByRole("button", { name: "Save these choices" }));
    expect(await card.findByText("Your choices for entcornell.com are saved.")).toBeInTheDocument();
    expect(screen.queryByText("Something went wrong. Try again.")).not.toBeInTheDocument();
  });

  it("sends only what changed, with the version, and saves again after a conflict", async () => {
    let tries = 0;
    const { user, fetch } = open("/portal/profile", {
      "GET auth/session": MEMBER,
      "GET me": () => ({ ...ME, person: { ...ME.person, version: tries ? 5 : 3 } }),
      "PATCH me/profile": (init) =>
        tries++ === 0
          ? fail(409, "version_conflict", "This changed meanwhile.")
          : { person: { ...ME.person, ...JSON.parse(init.body), version: 6 } },
    });
    await user.click(await screen.findByRole("button", { name: "Edit profile" }));
    expect(screen.getByLabelText("Current company")).toHaveAccessibleDescription(
      "Filled in from public sources. Check it.",
    );
    await user.type(screen.getByLabelText("Current city"), "Ithaca");
    await user.clear(screen.getByLabelText("Industries"));
    await user.type(screen.getByLabelText("Industries"), "Fintech, AI, ");
    await user.click(screen.getByLabelText("Mentoring"));
    await user.click(screen.getByRole("button", { name: "Save changes" }));
    expect(await screen.findByText(/changed somewhere else/)).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Save changes" }));
    expect(await screen.findByText("Saved.")).toBeInTheDocument();

    const [first, second] = calls(fetch, "PATCH me/profile");
    expect(first.body).toEqual({
      location: "Ithaca",
      industries: ["Fintech", "AI"],
      openTo: ["mentoring"],
    });
    expect(first.headers["If-Match"]).toBe("3");
    expect(second.headers["If-Match"]).toBe("5");
  });

  it("shows the API's problem next to its field, as a sentence, and goes to it", async () => {
    const { user } = open("/portal/profile", {
      "GET auth/session": MEMBER,
      "GET me": ME,
      "PATCH me/profile": json(
        {
          error: {
            code: "invalid",
            message: "Check the form.",
            fields: { website: "must be an http(s) link" },
          },
        },
        400,
      ),
    });
    await user.click(await screen.findByRole("button", { name: "Edit profile" }));
    await user.type(screen.getByLabelText("Website"), "not a link");
    await user.click(screen.getByRole("button", { name: "Save changes" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Check the form.");
    const website = screen.getByLabelText("Website");
    expect(website).toHaveAccessibleDescription("Use a link that starts with https://.");
    await waitFor(() => expect(website).toHaveFocus());
  });

  it("opens the form at its top, focus included, and so the profile once saved or cancelled", async () => {
    const { user } = open("/portal/profile", {
      "GET auth/session": MEMBER,
      "GET me": ME,
      "PATCH me/profile": (init) => ({
        person: { ...ME.person, ...JSON.parse(init.body), version: 4 },
      }),
    });
    const scrollTo = vi.spyOn(window, "scrollTo");
    await user.click(await screen.findByRole("button", { name: "Edit profile" }));
    expect(scrollTo).toHaveBeenLastCalledWith(0, 0);
    // What the form leaves out is said where it opens.
    expect(document.activeElement).toHaveTextContent(/photo, contact email and card.*aren't in/);
    scrollTo.mockClear();
    await user.click(screen.getByRole("button", { name: "Cancel" }));
    expect(scrollTo).toHaveBeenLastCalledWith(0, 0);
    expect(screen.getByRole("button", { name: "Edit profile" })).toHaveFocus();
    await user.click(screen.getByRole("button", { name: "Edit profile" }));
    await user.type(screen.getByLabelText("Current city"), "Ithaca");
    scrollTo.mockClear();
    await user.click(screen.getByRole("button", { name: "Save changes" }));
    expect(await screen.findByText("Saved.")).toBeInTheDocument();
    expect(scrollTo).toHaveBeenLastCalledWith(0, 0);
    expect(screen.getByRole("button", { name: "Edit profile" })).toHaveFocus();
  });

  it("shows what was just saved, before the directory has loaded again", async () => {
    const { user } = open("/portal/profile", {
      "GET auth/session": MEMBER,
      "GET me": ME,
      "PATCH me/profile": (init) => ({
        person: { ...ME.person, ...JSON.parse(init.body), version: 4 },
      }),
    });
    await user.click(await screen.findByRole("button", { name: "Edit profile" }));
    await user.type(screen.getByLabelText("Skills"), "Python");
    await user.click(screen.getByRole("button", { name: "Save changes" }));
    // The directory these tests answer with never gets the skill.
    const details = within(await screen.findByRole("region", { name: "Your details" }));
    expect(details.getByText("Python")).toBeInTheDocument();
  });

  it("holds Cancel while it saves, and leaves alone the page a member went to meanwhile", async () => {
    let answer;
    const { user, fetch } = open("/portal/profile", {
      "GET auth/session": MEMBER,
      "GET me": ME,
      "PATCH me/profile": () =>
        new Promise((resolve) => {
          answer = resolve;
        }),
    });
    await user.click(await screen.findByRole("button", { name: "Edit profile" }));
    await user.type(screen.getByLabelText("Current city"), "Ithaca");
    await user.click(screen.getByRole("button", { name: "Save changes" }));
    expect(screen.getByRole("button", { name: "Cancel" })).toBeDisabled();
    await user.click(screen.getByRole("link", { name: "Account" }));
    expect(await screen.findByRole("heading", { level: 1, name: "Account" })).toBeInTheDocument();
    const scrollTo = vi.spyOn(window, "scrollTo");
    const loads = () => fetch.mock.calls.filter(([url]) => url.endsWith("/bootstrap")).length;
    const before = loads();
    answer({ person: { ...ME.person, location: "Ithaca", version: 4 } });
    // The directory loads again, so the answer has been taken in.
    await waitFor(() => expect(loads()).toBe(before + 1));
    expect(scrollTo).not.toHaveBeenCalled();
  });

  it("asks for a name before saving, at the name field", async () => {
    const { user, fetch } = open("/portal/profile", {
      "GET auth/session": MEMBER,
      "GET me": ME,
    });
    await user.click(await screen.findByRole("button", { name: "Edit profile" }));
    const name = screen.getByLabelText("Full name");
    await user.clear(name);
    await user.click(screen.getByRole("button", { name: "Save changes" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Add your name.");
    expect(name).toHaveAccessibleDescription("Add your name.");
    expect(name).toHaveFocus();
    expect(calls(fetch, "PATCH me/profile")).toHaveLength(0);
  });

  it("lets a member without a profile add one", async () => {
    const { user, fetch } = open("/portal/profile", {
      "GET auth/session": MEMBER,
      "GET me": { account: account("active", { personId: null }), person: null },
      "POST me/profile": (init) =>
        json(
          { account: account("active"), person: { id: "p_newperson1", ...JSON.parse(init.body) } },
          201,
        ),
    });
    expect(await screen.findByText(/don't have a profile yet/)).toBeInTheDocument();
    expect(screen.getByLabelText("Full name")).toHaveValue("Pat Example");
    await user.type(screen.getByLabelText("Major(s)"), "Economics");
    await user.click(screen.getByRole("button", { name: "Add my profile" }));
    expect(await screen.findByText("Your profile is in the directory.")).toBeInTheDocument();
    const [created] = calls(fetch, "POST me/profile");
    expect(created.body).toMatchObject({
      name: "Pat Example",
      status: "new_member",
      majors: "Economics",
    });
  });

  it("lets a member pick a photo, see it and save it with the version", async () => {
    const { user, fetch } = open("/portal/profile", {
      "GET auth/session": MEMBER,
      "GET me": ME,
      "POST photos": json({ photo: "upload:madeupphoto0000000001" }, 201),
      "PATCH me/profile": (init) => ({
        person: { ...ME.person, ...JSON.parse(init.body), version: 4 },
      }),
    });
    const file = new File(["png"], "me.png", { type: "image/png" });
    await user.upload(await screen.findByLabelText("Add a photo"), file);
    expect(await screen.findByRole("img", { name: "Preview, not saved yet" })).toHaveAttribute(
      "src",
      expect.stringMatching(/^data:image\/png;base64,/),
    );
    await user.click(screen.getByRole("button", { name: "Save photo" }));
    // The message shows with the photo, not at the top of a long page.
    const section = within(screen.getByRole("region", { name: "Photo" }));
    expect(await section.findByText("Your photo is saved.")).toBeInTheDocument();

    const [upload] = fetch.mock.calls.filter(([url]) => url === "/api/portal/photos");
    expect(upload[1].body).toBe(file);
    expect(upload[1].headers["Content-Type"]).toBe("image/png");
    const [patch] = calls(fetch, "PATCH me/profile");
    expect(patch.body).toEqual({ photo: "upload:madeupphoto0000000001" });
    expect(patch.headers["If-Match"]).toBe("3");
    expect(screen.queryByRole("img", { name: "Preview, not saved yet" })).not.toBeInTheDocument();

    // Another photo picked isn't saved yet, so the message goes.
    await user.upload(screen.getByLabelText("Change your photo"), file);
    expect(await section.findByRole("button", { name: "Save photo" })).toBeInTheDocument();
    expect(section.queryByText("Your photo is saved.")).not.toBeInTheDocument();
  });

  it("refuses other files and shows the API's problem with a photo", async () => {
    const { user } = open("/portal/profile", {
      "GET auth/session": MEMBER,
      "GET me": ME,
      "POST photos": fail(413, "too_large", "That photo is over 1.5 MB."),
    });
    const input = await screen.findByLabelText("Add a photo");
    await userEvent
      .setup({ applyAccept: false })
      .upload(input, new File(["gif"], "me.gif", { type: "image/gif" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Use a photo: JPEG, PNG, WebP or HEIC.",
    );
    expect(input).toHaveAttribute("aria-invalid", "true");
    expect(screen.queryByRole("button", { name: "Save photo" })).not.toBeInTheDocument();

    await user.upload(input, new File(["png"], "me.png", { type: "image/png" }));
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Save photo" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("That photo is over 1.5 MB.");
  });

  it("saves the photo again after a conflict without uploading it twice", async () => {
    let tries = 0;
    const { user, fetch } = open("/portal/profile", {
      "GET auth/session": MEMBER,
      "GET me": () => ({ ...ME, person: { ...ME.person, version: tries ? 5 : 3 } }),
      "POST photos": json({ photo: "upload:madeupphoto0000000002" }, 201),
      "PATCH me/profile": (init) =>
        tries++ === 0
          ? fail(409, "version_conflict", "This changed meanwhile.")
          : { person: { ...ME.person, ...JSON.parse(init.body), version: 6 } },
    });
    await user.upload(
      await screen.findByLabelText("Add a photo"),
      new File(["webp"], "me.webp", { type: "image/webp" }),
    );
    await user.click(screen.getByRole("button", { name: "Save photo" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(/changed somewhere else/);
    await user.click(screen.getByRole("button", { name: "Save photo" }));
    expect(await screen.findByText("Your photo is saved.")).toBeInTheDocument();

    expect(fetch.mock.calls.filter(([url]) => url === "/api/portal/photos")).toHaveLength(1);
    const [first, second] = calls(fetch, "PATCH me/profile");
    expect(first.headers["If-Match"]).toBe("3");
    expect(second.headers["If-Match"]).toBe("5");
    expect(second.body).toEqual({ photo: "upload:madeupphoto0000000002" });
  });

  it("lets a member without a profile add a photo once it exists", async () => {
    const created = { ...ME.person, enrichedFields: [], version: 1 };
    const { user, fetch } = open("/portal/profile", {
      "GET auth/session": MEMBER,
      "GET me": { account: account("active", { personId: null }), person: null },
      "POST me/profile": json({ account: account("active"), person: created }, 201),
      "POST photos": json({ photo: "upload:madeupphoto0000000003" }, 201),
      "PATCH me/profile": (init) => ({ person: { ...created, ...JSON.parse(init.body) } }),
    });
    expect(await screen.findByText(/don't have a profile yet/)).toBeInTheDocument();
    // Only the form to add one, and the way to Sign out.
    expect(screen.queryAllByRole("region")).toEqual([]);
    expect(screen.getByText(/^To sign out/)).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Add my profile" }));
    await user.upload(
      await screen.findByLabelText("Add a photo"),
      new File(["png"], "me.png", { type: "image/png" }),
    );
    await user.click(screen.getByRole("button", { name: "Save photo" }));
    expect(await screen.findByText("Your photo is saved.")).toBeInTheDocument();
    expect(calls(fetch, "PATCH me/profile")[0].headers["If-Match"]).toBe("1");
  });

  it("offers Google sign-in to the brother password", async () => {
    mockGoogle();
    const { user, fetch } = open("/portal/profile", {
      "GET auth/session": READER,
      "POST auth/google": { ...MEMBER, decision: "existing" },
      "GET me": ME,
    });
    expect(
      await screen.findByText(/sign in with google to edit your profile/i),
    ).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Sign in with Google" }));
    expect(await screen.findByRole("button", { name: "Edit profile" })).toBeInTheDocument();
    expect(calls(fetch, "POST auth/google")[0].body).toEqual({ credential: "google-id-token" });
  });

  it("doesn't send the brother password back to itself when Google's button can't load", async () => {
    open("/portal/profile", { "GET auth/session": READER });
    expect(await screen.findByText(/reading with the brother password/)).toBeInTheDocument();
    await failGoogle();
    expect(
      await screen.findByText("Google sign-in didn't load. Check your connection and try again."),
    ).toBeInTheDocument();
  });

  it("starts a new profile in the class of the invite the account came in with", async () => {
    const { user, fetch } = open("/portal/profile", {
      "GET auth/session": MEMBER,
      "GET me": {
        account: account("active", { personId: null, invitePledgeClass: "Omicron" }),
        person: null,
      },
      "POST me/profile": (init) =>
        json(
          {
            account: account("active"),
            person: { id: "p_newperson1", ...JSON.parse(init.body) },
          },
          201,
        ),
    });
    expect(await screen.findByLabelText(/Pledge class/)).toHaveValue("Omicron");
    await user.click(screen.getByRole("button", { name: "Add my profile" }));
    expect(await screen.findByText("Your profile is in the directory.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Edit profile" })).toHaveFocus();
    const [created] = calls(fetch, "POST me/profile");
    expect(created.body).toMatchObject({ pledgeClass: "Omicron" });
  });

  it("changes the contact email with the profile's version", async () => {
    const withEmail = { ...ME, person: { ...ME.person, email: "pat@school.example" } };
    let tries = 0;
    const { user, fetch } = open("/portal/profile", {
      "GET auth/session": MEMBER,
      "GET me": withEmail,
      "PATCH me/profile": (init) =>
        tries++ === 0
          ? json(
              {
                error: {
                  code: "conflict",
                  message: "That value is already used by another record.",
                  fields: { email: "already used" },
                },
              },
              409,
            )
          : { person: { ...withEmail.person, ...JSON.parse(init.body), version: 4 } },
    });
    const section = within(await screen.findByRole("region", { name: "Contact email" }));
    expect(section.getByText(/where the chapter reaches you/)).toBeInTheDocument();
    expect(section.getByText("pat@school.example")).toBeInTheDocument();
    await user.click(section.getByRole("button", { name: "Change email" }));
    const input = section.getByLabelText("Email");
    expect(input).toHaveFocus();
    expect(input).toHaveValue("pat@school.example");
    await user.clear(input);
    await user.type(input, "taken@example.com");
    await user.click(section.getByRole("button", { name: "Save email" }));
    expect(await section.findByRole("alert")).toHaveTextContent(
      "Another profile already uses that email.",
    );
    expect(input).toHaveAccessibleDescription("Another profile already uses that email.");
    await user.clear(input);
    await user.type(input, "pat.personal@example.com");
    await user.click(section.getByRole("button", { name: "Save email" }));
    expect(await section.findByText("Your contact email is saved.")).toBeInTheDocument();
    expect(section.getByText("pat.personal@example.com")).toBeInTheDocument();
    const [, saved] = calls(fetch, "PATCH me/profile");
    expect(saved.body).toEqual({ email: "pat.personal@example.com" });
    expect(saved.headers["If-Match"]).toBe("3");
    expect(section.getByRole("button", { name: "Change email" })).toHaveFocus();
    await user.click(section.getByRole("button", { name: "Change email" }));
    expect(section.queryByText("Your contact email is saved.")).not.toBeInTheDocument();
  });

  it("leaves the contact email as it was on Cancel, with no problem still showing", async () => {
    const { user } = open("/portal/profile", {
      "GET auth/session": MEMBER,
      "GET me": { ...ME, person: { ...ME.person, email: "pat@school.example" } },
      "PATCH me/profile": fail(400, "invalid", "Check the email."),
    });
    const section = within(await screen.findByRole("region", { name: "Contact email" }));
    await user.click(section.getByRole("button", { name: "Change email" }));
    await user.type(section.getByLabelText("Email"), "x");
    await user.click(section.getByRole("button", { name: "Save email" }));
    expect(await section.findByRole("alert")).toHaveTextContent("Check the email.");
    await user.click(section.getByRole("button", { name: "Cancel" }));
    expect(section.queryByRole("alert")).not.toBeInTheDocument();
    expect(section.getByText("pat@school.example")).toBeInTheDocument();
    expect(section.getByRole("button", { name: "Change email" })).toHaveFocus();
  });
});
