import { screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  MEMBER,
  PAT,
  account,
  calls,
  fail,
  failGoogle,
  mockGoogle,
  open,
} from "../../test/memberApi";

// The Account page: how a member signs in, and Sign out.
const ME = { account: account("active"), person: { ...PAT, enrichedFields: [] } };

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  delete window.google;
});

describe("Account", () => {
  it("has only the sign-in and Sign out, and leads to Profile for everything else", async () => {
    const { user } = open("/portal/account", { "GET auth/session": MEMBER, "GET me": ME });
    const page = within(await screen.findByRole("main"));
    expect(await page.findByRole("heading", { level: 1, name: "Account" })).toBeInTheDocument();
    expect(page.getAllByRole("region")).toEqual([page.getByRole("region", { name: "Sign-in" })]);
    expect(page.getAllByRole("button").map((button) => button.textContent)).toEqual([
      "Use another Google account",
      "Sign out",
    ]);
    await user.click(page.getByRole("link", { name: "Profile" }));
    expect(await screen.findByRole("heading", { level: 1, name: "Profile" })).toBeInTheDocument();
    expect(await screen.findByRole("button", { name: "Edit profile" })).toBeInTheDocument();
    expect(screen.queryByRole("region", { name: "Sign-in" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Sign out" })).not.toBeInTheDocument();
  });

  it("shows the Google account a member signs in with and moves it to another one", async () => {
    const google = mockGoogle();
    const moved = account("active", { email: "pat.personal@example.com" });
    let session = MEMBER;
    const { user, fetch } = open("/portal/account", {
      "GET auth/session": () => session,
      "POST me/google": () => {
        session = { ...MEMBER, account: moved };
        return { account: moved };
      },
    });
    const section = within(await screen.findByRole("region", { name: "Sign-in" }));
    expect(section.getByText("pat@example.com")).toBeInTheDocument();
    expect(section.queryByRole("button", { name: "Sign in with Google" })).toBeNull();
    await user.click(section.getByRole("button", { name: "Use another Google account" }));
    expect(section.getByText(/pat@example\.com no longer signs you in/)).toBeInTheDocument();
    // Google's button usually offers the account already in use: the page says how to pick another.
    expect(section.getByText(/Use another account/)).toBeInTheDocument();
    expect(google.renderButton).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ text: "continue_with" }),
    );
    await user.click(section.getByRole("button", { name: "Sign in with Google" }));
    expect(
      await section.findByText(
        "You now sign in with pat.personal@example.com. Your old Google account no longer signs you in.",
      ),
    ).toBeInTheDocument();
    // The session loads again, so the page names the new account from then on.
    expect(
      await section.findByText("pat.personal@example.com", { selector: "strong" }),
    ).toBeVisible();
    expect(calls(fetch, "POST me/google")[0].body).toEqual({ credential: "google-id-token" });
  });

  it("names the new account at once, even when the session can't load again", async () => {
    mockGoogle();
    let moved = false;
    const { user } = open("/portal/account", {
      "GET auth/session": () => (moved ? fail(500, "server_error", "Try again.") : MEMBER),
      "POST me/google": () => {
        moved = true;
        return { account: account("active", { email: "pat.personal@example.com" }) };
      },
    });
    const section = within(await screen.findByRole("region", { name: "Sign-in" }));
    await user.click(section.getByRole("button", { name: "Use another Google account" }));
    await user.click(section.getByRole("button", { name: "Sign in with Google" }));
    expect(await section.findByText(/^You now sign in with/)).toBeInTheDocument();
    expect(section.getByText("pat.personal@example.com", { selector: "strong" })).toBeVisible();
    expect(section.queryByText("pat@example.com")).not.toBeInTheDocument();
  });

  it("says what the API answers when the new Google account is taken", async () => {
    mockGoogle();
    const { user } = open("/portal/account", {
      "GET auth/session": MEMBER,
      "POST me/google": fail(
        409,
        "conflict",
        "That Google account already has its own portal account. Ask an admin to move your profile to it.",
      ),
    });
    const section = within(await screen.findByRole("region", { name: "Sign-in" }));
    await user.click(section.getByRole("button", { name: "Use another Google account" }));
    await user.click(section.getByRole("button", { name: "Sign in with Google" }));
    expect(await section.findByRole("alert")).toHaveTextContent(
      /Ask an admin to move your profile/,
    );
    expect(section.getByText("pat@example.com")).toBeInTheDocument();
    await user.click(section.getByRole("button", { name: "Cancel" }));
    expect(section.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("moves focus to the instructions and back to the button on Cancel", async () => {
    mockGoogle();
    const { user } = open("/portal/account", { "GET auth/session": MEMBER });
    const section = within(await screen.findByRole("region", { name: "Sign-in" }));
    await user.click(section.getByRole("button", { name: "Use another Google account" }));
    expect(document.activeElement.tagName).toBe("P");
    expect(document.activeElement).toHaveTextContent(/Sign in to the Google account you want/);
    await user.click(section.getByRole("button", { name: "Cancel" }));
    expect(section.getByRole("button", { name: "Use another Google account" })).toHaveFocus();
  });

  it("says Google's button didn't load without sending the member to the brother password", async () => {
    const { user } = open("/portal/account", { "GET auth/session": MEMBER });
    const section = within(await screen.findByRole("region", { name: "Sign-in" }));
    await user.click(section.getByRole("button", { name: "Use another Google account" }));
    await failGoogle();
    expect(
      await section.findByText("Google sign-in didn't load. Check your connection and try again."),
    ).toBeInTheDocument();
    expect(section.queryByText(/brother password/)).toBeNull();
  });

  it("lets a member without a profile move their sign-in too", async () => {
    open("/portal/account", {
      "GET auth/session": { ...MEMBER, account: account("active", { personId: null }) },
    });
    const section = within(await screen.findByRole("region", { name: "Sign-in" }));
    expect(section.getByRole("button", { name: "Use another Google account" })).toBeVisible();
  });
});
