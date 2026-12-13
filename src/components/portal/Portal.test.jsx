import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import App from "../../App";
import { alumni } from "../AlumniData";
import { brotherhood } from "../BrothersData";
import { findPeople, people } from "./people";
import { pastEboards } from "./historyData";
import { ACCESS_KEY, PASSWORD_HASH } from "./portalAccess";

function openSignedIn(path) {
  localStorage.setItem(ACCESS_KEY, PASSWORD_HASH);
  window.history.pushState({}, "", path);
  render(<App />);
  return userEvent.setup();
}

beforeEach(() => localStorage.clear());
afterEach(() => vi.restoreAllMocks());

describe("Portal access", () => {
  it("shows nobody until the password is right", async () => {
    const user = userEvent.setup();
    window.history.pushState({}, "", "/portal");
    render(<App />);
    await user.type(screen.getByLabelText("Password"), "wrong");
    await user.click(screen.getByRole("button", { name: "Sign in" }));
    expect(await screen.findByText(/not the password/i)).toBeInTheDocument();
    expect(screen.queryByText("Member Directory")).not.toBeInTheDocument();
  });

  it("opens and is remembered when the password's hash matches", async () => {
    // The repository is public: the test fakes the hash instead of spelling out the password.
    const bytes = Uint8Array.from(PASSWORD_HASH.match(/../g), (hex) => Number.parseInt(hex, 16));
    vi.spyOn(crypto.subtle, "digest").mockResolvedValue(bytes.buffer);
    const user = userEvent.setup();
    window.history.pushState({}, "", "/portal");
    render(<App />);
    await user.type(screen.getByLabelText("Password"), "the password");
    await user.click(screen.getByRole("button", { name: "Sign in" }));
    expect(await screen.findByText("Member Directory")).toBeInTheDocument();
    expect(localStorage.getItem(ACCESS_KEY)).toBe(PASSWORD_HASH);
  });

  it("signs out from the account page", async () => {
    const user = openSignedIn("/portal/account");
    await user.click(await screen.findByRole("button", { name: "Sign out" }));
    expect(screen.getByLabelText("Password")).toBeInTheDocument();
    expect(localStorage).toHaveLength(0);
  });
});

describe("Directory", () => {
  it("lists every active member and alum once", () => {
    expect(people).toHaveLength(brotherhood.flatMap((g) => g.members).length + alumni.length);
    expect(new Set(people.map((p) => p.email)).size).toBe(people.length);
  });

  it("combines the search with the filters", () => {
    const found = findPeople("computer", { status: "Alumni", year: "2026" });
    expect(found.length).toBeGreaterThan(0);
    expect(found.every((p) => p.isAlum && p.year === "2026")).toBe(true);
    expect(findPeople("SCHNIEROW sadie", {}).map((p) => p.name)).toEqual(["Sadie Schnierow"]);
  });

  it("filters from the page and clears", async () => {
    const user = openSignedIn("/portal");
    expect(await screen.findByText(`${people.length} members`)).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Filter" }));
    await user.selectOptions(screen.getByLabelText("Status"), "Alumni");
    expect(screen.getByText(`${alumni.length} members`)).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Clear" }));
    expect(screen.getByText(`${people.length} members`)).toBeInTheDocument();
  });
});

describe("History", () => {
  it("only names people who are in the directory", () => {
    const names = new Set(people.map((p) => p.name));
    const unknown = pastEboards
      .flatMap((e) => e.positions.flatMap((p) => p.people))
      .filter((name) => !names.has(name));
    expect(unknown).toEqual([]);
  });

  it("opens each name's profile", async () => {
    const user = openSignedIn("/portal/history");
    await user.click((await screen.findAllByRole("button", { name: "Christine Zhou" }))[0]);
    const profile = screen.getByRole("dialog", { name: "Christine Zhou" });
    expect(within(profile).getByRole("link", { name: /email christine/i })).toBeInTheDocument();
    await user.click(within(profile).getByRole("button", { name: "Close" }));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });
});

describe("Connections", () => {
  it("lists a topic's people and opens them", async () => {
    const user = openSignedIn("/portal/connections");
    await user.click(await screen.findByRole("button", { name: "Ventures" }));
    await user.click(screen.getByRole("button", { name: /^Stride/ }));
    await user.click(screen.getByRole("button", { name: "Kate Stiens" }));
    expect(screen.getByRole("dialog", { name: "Kate Stiens" })).toBeInTheDocument();
  });

  it("finds an interest for almost everyone", () => {
    const without = people.filter((p) => p.interests.length === 0).map((p) => p.name);
    expect(without.length).toBeLessThan(people.length * 0.05);
  });
});
