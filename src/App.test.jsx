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
  ["/brothers/nobody-example", /brother not found/i],
  ["/newsletter", /newsletter/i],
  ["/portal", /member portal/i],
];

describe("App routes", () => {
  it.each(ROUTES)("renders %s", async (path, heading) => {
    window.history.pushState({}, "", path);
    render(<App />);
    expect((await screen.findAllByRole("heading", { level: 1, name: heading })).length).toBe(1);
  });

  // The way in is a secret (founders/Portrait.jsx): no public page links to the portal.
  it.each([...ROUTES.filter(([path]) => path !== "/portal"), ["/privacy", /privacy/i]])(
    "has no link to the portal on %s",
    async (path, heading) => {
      window.history.pushState({}, "", path);
      render(<App />);
      await screen.findAllByRole("heading", { level: 1, name: heading });
      const links = [...document.querySelectorAll("a[href]")].map((a) => a.getAttribute("href"));
      expect(links.length).toBeGreaterThan(0);
      expect(links.filter((href) => /^(https?:\/\/[^/]*)?\/portal/i.test(href))).toEqual([]);
    },
  );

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

  it("takes the navbar's logo to the home page and closes the phone menu", async () => {
    window.history.pushState({}, "", "/about");
    render(<App />);
    await screen.findByRole("heading", { level: 1, name: /about us/i });
    const nav = document.querySelector("nav.navbar");
    const logo = within(nav).getByRole("link", { name: "ENT home" });
    expect(logo).toHaveAttribute("href", "/");
    // The first stop for the keyboard, before the menu button and the links.
    await userEvent.tab();
    expect(logo).toHaveFocus();

    const menu = within(nav).getByRole("button", { name: "Toggle menu" });
    await userEvent.click(menu);
    expect(menu).toHaveAttribute("aria-expanded", "true");
    await userEvent.click(logo);
    expect(
      await screen.findByRole("heading", { level: 1, name: /live in the future/i }),
    ).toBeInTheDocument();
    expect(window.location.pathname).toBe("/");
    expect(menu).toHaveAttribute("aria-expanded", "false");
  });

  it("brings the home page back to its top from the logo on the see-through header", async () => {
    const scrollTo = vi.spyOn(window, "scrollTo");
    window.history.pushState({}, "", "/");
    render(<App />);
    await screen.findByRole("heading", { level: 1, name: /live in the future/i });
    const nav = document.querySelector("nav.navbar");
    expect(nav).toHaveClass("navbar-home");
    scrollTo.mockClear();
    await userEvent.click(within(nav).getByRole("link", { name: "ENT home" }));
    expect(scrollTo).toHaveBeenCalledWith(0, 0);
    expect(window.location.pathname).toBe("/");
    scrollTo.mockRestore();
  });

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
