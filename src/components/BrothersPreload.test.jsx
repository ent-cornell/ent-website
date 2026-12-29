import { render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";
import Brothers from "./Brothers";

// Counts the page's downloads of the static list. What is in it doesn't matter here.
const download = vi.hoisted(() => vi.fn());
vi.mock("./BrothersData", () => {
  download();
  return { eboard: [], brotherhood: [] };
});

afterEach(() => vi.unstubAllGlobals());

// The headshots that stand in for lost photos are in that list. Asking for it only once a photo
// has failed would reload the tab of a visitor whose connection dropped (reloadAfterDeploy.js).
describe("Brothers, while every photo still loads", () => {
  it("downloads the static list as soon as the feed answers", async () => {
    const people = [{ id: "p_aaaaaaaaaa", name: "Ada Example", pledgeClass: "Xi" }];
    vi.stubGlobal("fetch", async () => new Response(JSON.stringify({ people })));
    render(
      <MemoryRouter>
        <Brothers />
      </MemoryRouter>,
    );
    expect(await screen.findByRole("heading", { name: "Xi Class" })).toBeInTheDocument();
    await waitFor(() => expect(download).toHaveBeenCalledOnce());
  });
});
