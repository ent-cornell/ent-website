import { act, render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";
import Apply from "./Apply";
import { APPLICATION_FORM_URL } from "./applicationConfig";
import { withoutDetails } from "./visitDetails";

function visit(props) {
  render(
    <MemoryRouter initialEntries={["/apply"]}>
      <Routes>
        <Route path="/apply" element={<Apply {...props} />} />
        <Route path="/recruitment" element={<p>Recruitment page</p>} />
      </Routes>
    </MemoryRouter>,
  );
}

describe("Apply", () => {
  afterEach(() => vi.useRealTimers());

  it("opens the form after a moment, with a link in case it doesn't", () => {
    vi.useFakeTimers();
    const leave = vi.fn();
    visit({ open: true, leave });
    expect(screen.getByRole("link", { name: "go to the form" })).toHaveAttribute(
      "href",
      APPLICATION_FORM_URL,
    );
    expect(leave).not.toHaveBeenCalled();
    act(() => vi.advanceTimersByTime(1000));
    expect(leave).toHaveBeenCalledOnce();
  });

  it("shows the recruitment page while applications are closed", () => {
    const leave = vi.fn();
    visit({ open: false, leave });
    expect(screen.getByText("Recruitment page")).toBeInTheDocument();
    expect(leave).not.toHaveBeenCalled();
  });
});

describe("what a counted visit sends", () => {
  it("leaves out searches and filters, and keeps where the link was posted", () => {
    const url = "https://www.entcornell.com/studentVentures?q=jane+doe&sector=AI&utm_source=ig#top";
    expect(withoutDetails({ type: "pageview", url })).toEqual({
      type: "pageview",
      url: "https://www.entcornell.com/studentVentures?utm_source=ig",
    });
  });
});
