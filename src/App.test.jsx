import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import App from "./App";

// Every route and a heading that proves its page rendered, not just the layout.
const ROUTES = [
  ["/", /live in the future/i],
  ["/about", /about us/i],
  ["/Values", /values/i],
  ["/studentVentures", /student ventures/i],
  ["/SBC", /small business collective/i],
  ["/recruitment", /fall \d{4}/i],
  ["/brothers", /brothers/i],
  ["/newsletter", /newsletter/i],
  ["/portal", /member portal/i],
];

describe("App routes", () => {
  it.each(ROUTES)("renders %s", async (path, heading) => {
    window.history.pushState({}, "", path);
    render(<App />);
    expect((await screen.findAllByRole("heading", { level: 1, name: heading })).length).toBe(1);
  });

  it("redirects the old /new preview to the home", async () => {
    window.history.pushState({}, "", "/new");
    render(<App />);
    expect(
      await screen.findByRole("heading", { level: 1, name: /live in the future/i }),
    ).toBeInTheDocument();
    expect(window.location.pathname).toBe("/");
  });

  it("redirects /members to /brothers", async () => {
    window.history.pushState({}, "", "/members");
    render(<App />);
    expect(await screen.findByRole("heading", { level: 1, name: /brothers/i })).toBeInTheDocument();
    expect(window.location.pathname).toBe("/brothers");
  });

  it.each(["/no-such-page", "/studentventures/old/link"])(
    "says %s doesn't exist, with the navbar, the footer and a way back",
    async (path) => {
      window.history.pushState({}, "", path);
      render(<App />);
      const main = await screen.findByRole("main");
      expect(
        within(main).getByRole("heading", { level: 1, name: "Page not found" }),
      ).toBeInTheDocument();
      expect(within(main).getByRole("link", { name: "Home" })).toHaveAttribute("href", "/");
      expect(within(main).getByRole("link", { name: "Student Ventures" })).toHaveAttribute(
        "href",
        "/studentVentures",
      );
      expect(screen.getByRole("navigation", { name: "Footer" })).toBeInTheDocument();
    },
  );

  it("opens a page from the footer at its top", async () => {
    const scrollTo = vi.spyOn(window, "scrollTo");
    window.history.pushState({}, "", "/SBC");
    render(<App />);
    await screen.findByRole("heading", { level: 1, name: /small business collective/i });
    scrollTo.mockClear();
    const footer = screen.getByRole("navigation", { name: "Footer" });
    await userEvent.click(within(footer).getByRole("link", { name: "Privacy" }));
    expect(await screen.findByRole("heading", { level: 1, name: "Privacy" })).toBeInTheDocument();
    expect(scrollTo).toHaveBeenCalledWith(0, 0);
    scrollTo.mockRestore();
  });
});
