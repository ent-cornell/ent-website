import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { describe, expect, it } from "vitest";
import { issues } from "./NewsletterData";
import NewsletterPage from "./NewsletterPage";

const issue = issues[0];

// `entries` is the tab's history; the issue is the last entry.
function open(entries) {
  render(
    <MemoryRouter initialEntries={entries} initialIndex={entries.length - 1}>
      <Routes>
        <Route path="/newsletter" element={<h1>All issues</h1>} />
        <Route path="/newsletter/:id" element={<NewsletterPage />} />
        <Route path="/about" element={<h1>About</h1>} />
      </Routes>
    </MemoryRouter>,
  );
  return userEvent.setup();
}

describe("NewsletterPage", () => {
  it("goes back to the list from an issue that opened the tab", async () => {
    const user = open([`/newsletter/${issue.id}`]);
    await user.click(screen.getByRole("button", { name: "← Back" }));
    expect(screen.getByRole("heading", { name: "All issues" })).toBeInTheDocument();
  });

  it("goes back the way the browser does after a visit within the site", async () => {
    const user = open(["/about", `/newsletter/${issue.id}`]);
    await user.click(screen.getByRole("button", { name: "← Back" }));
    expect(screen.getByRole("heading", { name: "About" })).toBeInTheDocument();
  });

  it("closes the full screen view on a click around the pages, not on a page", async () => {
    const user = open([`/newsletter/${issue.id}`]);
    await user.click(screen.getByRole("button", { name: "View full screen" }));
    const dialog = screen.getByRole("dialog", { name: `${issue.title} full screen` });
    await user.click(within(dialog).getAllByRole("img")[0]);
    expect(dialog).toBeInTheDocument();
    await user.click(dialog);
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });
});
