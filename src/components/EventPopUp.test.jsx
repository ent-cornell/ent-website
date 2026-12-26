import { act, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import EventPopUp from "./EventPopUp";

// A day before the season's first event (recruitmentEvents.js), so there is one to show.
beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date(2026, 7, 20, 12));
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  delete document.documentElement.scrollHeight;
});

function open(page = null) {
  render(
    <MemoryRouter>
      {page}
      <EventPopUp />
    </MemoryRouter>,
  );
}

const popup = () => screen.queryByRole("complementary", { name: "Upcoming recruitment event" });

describe("EventPopUp", () => {
  it("shows after ten quiet seconds and goes away on Escape", () => {
    open();
    expect(popup()).not.toBeInTheDocument();
    act(() => vi.advanceTimersByTime(10_000));
    expect(popup()).toBeInTheDocument();
    fireEvent.keyDown(document, { key: "Escape" });
    expect(popup()).not.toBeInTheDocument();
  });

  it("waits on the home page until the pinned hero has scrolled away", () => {
    open(<section className="home-hero" />);
    let heroBottom = 5000;
    vi.spyOn(document.querySelector(".home-hero"), "getBoundingClientRect").mockImplementation(
      () => ({ bottom: heroBottom }),
    );
    act(() => vi.advanceTimersByTime(10_000));
    expect(popup()).not.toBeInTheDocument();

    // Past the hero, and more than a third of the way down the page.
    heroBottom = 0;
    Object.defineProperty(document.documentElement, "scrollHeight", {
      configurable: true,
      value: 3000,
    });
    vi.spyOn(window, "scrollY", "get").mockReturnValue(2000);
    fireEvent.scroll(window);
    expect(popup()).toBeInTheDocument();
  });
});
