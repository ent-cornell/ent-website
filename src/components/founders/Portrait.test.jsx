import { fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";
import Portrait from "./Portrait";

function renderPortrait() {
  const { container } = render(
    <MemoryRouter initialEntries={["/"]}>
      <Routes>
        <Route path="/" element={<Portrait />} />
        <Route path="/portal" element={<p>Portal</p>} />
      </Routes>
    </MemoryRouter>,
  );
  return container.querySelector("canvas");
}

// Clicks the portrait at these times, in ms.
function tapAt(canvas, times) {
  const now = vi.spyOn(Date, "now");
  for (const time of times) {
    if (!canvas.isConnected) return;
    now.mockReturnValue(time);
    fireEvent.click(canvas);
  }
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe("Portrait", () => {
  it("opens the member portal after four quick taps", () => {
    tapAt(renderPortrait(), [1000, 1500, 2100, 2700]);
    expect(screen.getByText("Portal")).toBeInTheDocument();
  });

  it("starts counting again after a slow tap", () => {
    const canvas = renderPortrait();
    tapAt(canvas, [1000, 1500, 2300, 2900, 3500]);
    expect(screen.queryByText("Portal")).not.toBeInTheDocument();
    tapAt(canvas, [4000]);
    expect(screen.getByText("Portal")).toBeInTheDocument();
  });

  it("shows no hint and keeps taps from zooming on phones", () => {
    const canvas = renderPortrait();
    expect(canvas).not.toHaveAttribute("title");
    expect(canvas.style.cursor).toBe("");
    expect(canvas.style.touchAction).toBe("manipulation");
  });
});
