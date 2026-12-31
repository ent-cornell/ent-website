import { render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import App from "../App";

describe("Privacy", () => {
  it("says what the portal keeps and how to ask for changes", async () => {
    window.history.pushState({}, "", "/privacy");
    render(<App />);
    expect(await screen.findByRole("heading", { level: 1, name: "Privacy" })).toBeInTheDocument();
    expect(screen.getByText(/never sell what google sends/i)).toBeInTheDocument();
    // It says what is public, what is kept for good and what a deletion leaves behind.
    expect(screen.getByText(/two parts are public/i)).toHaveTextContent("names of its founders");
    expect(screen.getByText(/choose to show a profile card/i)).toHaveTextContent(
      "pledge class, graduation year, majors and minors",
    );
    expect(screen.getByText(/choose to show a profile card/i)).toHaveTextContent(
      "email only if they choose",
    );
    expect(screen.queryByText(/nothing in the portal is public/i)).not.toBeInTheDocument();
    expect(screen.getByText(/a change history/i)).toHaveTextContent("as long as the portal runs");
    expect(screen.getByText(/can't yet erase it completely/i)).toHaveTextContent("35 days");
    expect(screen.getByText(/until you have a profile/i)).toHaveTextContent("author");
    // It names the portal without a link: that is in the footer.
    expect(screen.getByText(/this page is about the member portal/i)).toBeInTheDocument();
    const page = screen.getByRole("main");
    expect(within(page).queryByRole("link", { name: /portal/i })).not.toBeInTheDocument();
    const contact = screen.getByRole("link", { name: "ent.cornell@gmail.com" });
    expect(contact.getAttribute("href")).toMatch(/^mailto:ent\.cornell@gmail\.com/);
  });

  it("says what is counted when someone visits the site", async () => {
    window.history.pushState({}, "", "/privacy");
    render(<App />);
    const visits = await screen.findByRole("region", { name: "Visits to this site" });
    expect(visits).toHaveTextContent("Vercel Web Analytics");
    expect(visits).toHaveTextContent("uses no cookies");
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
