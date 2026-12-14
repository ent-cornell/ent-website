import { render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import App from "../App";

describe("Privacy", () => {
  it("says what the portal keeps and how to ask for changes", async () => {
    window.history.pushState({}, "", "/privacy");
    render(<App />);
    expect(await screen.findByRole("heading", { level: 1, name: "Privacy" })).toBeInTheDocument();
    expect(screen.getByText(/only to sign you in\. we never sell it/i)).toBeInTheDocument();
    const contact = screen.getByRole("link", { name: "ent.cornell@gmail.com" });
    expect(contact.getAttribute("href")).toMatch(/^mailto:ent\.cornell@gmail\.com/);
  });

  it("is linked from the footer of the home page", async () => {
    window.history.pushState({}, "", "/");
    render(<App />);
    const footer = await screen.findByRole("navigation", { name: "Footer" });
    expect(within(footer).getByRole("link", { name: "Privacy" })).toHaveAttribute(
      "href",
      "/privacy",
    );
  });
});
