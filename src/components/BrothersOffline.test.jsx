import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it, vi } from "vitest";
import Brothers from "./Brothers";

// A tab opened before a deploy that renamed the page's files: neither the feed's code nor the
// static list loads, so the page asks for a reload instead of showing an empty Brotherhood.
vi.mock("./brothersFeed", () => {
  throw new Error("Failed to fetch dynamically imported module");
});
vi.mock("./BrothersData", () => {
  throw new Error("Failed to fetch dynamically imported module");
});

describe("Brothers, when its own files can't load", () => {
  it("offers a reload of the page instead of an empty list", async () => {
    render(
      <MemoryRouter>
        <Brothers />
      </MemoryRouter>,
    );
    expect(await screen.findByText(/The brotherhood didn't load/)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Reload the page" })).toHaveAttribute(
      "href",
      "/brothers",
    );
    expect(screen.queryByText("Loading the brotherhood.")).not.toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "Brotherhood" })).not.toBeInTheDocument();
  });
});
