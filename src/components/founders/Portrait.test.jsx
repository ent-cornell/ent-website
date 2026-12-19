import { fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import Portrait from "./Portrait";

// The drawing is 123 by 142 cells with 4 of room around it: at 4 px a cell, his head is
// centered at (232, 144) with a radius of 120 px (FACE in Portrait.jsx).
const BOX = { left: 0, top: 0, right: 508, bottom: 584, width: 508, height: 584, x: 0, y: 0 };
const CENTER = { x: 232, y: 144 };
const RADIUS = 120;

function renderPortrait() {
  const { container } = render(
    <MemoryRouter initialEntries={["/"]}>
      <Routes>
        <Route path="/" element={<Portrait />} />
        <Route path="/portal" element={<p>Portal</p>} />
      </Routes>
    </MemoryRouter>,
  );
  const canvas = container.querySelector("canvas");
  canvas.getBoundingClientRect = () => BOX;
  return canvas;
}

// Clicks the portrait this many ms apart.
function tap(canvas, gaps) {
  for (const gap of gaps) {
    vi.advanceTimersByTime(gap);
    fireEvent.click(canvas);
  }
}

// Moves the pointer around his face, from one angle to another in degrees, at this many face
// radii from its center, a point every `step` degrees and every 30 ms.
function trace(target, { from = 0, to = 360, radius = 1, step = 20, type = "mouse" } = {}) {
  const sign = Math.sign(to - from) || 1;
  for (let degrees = from; sign * (to - degrees) >= 0; degrees += sign * step) {
    vi.advanceTimersByTime(30);
    const angle = (degrees * Math.PI) / 180;
    fireEvent.pointerMove(target, {
      pointerType: type,
      clientX: CENTER.x + Math.cos(angle) * radius * RADIUS,
      clientY: CENTER.y + Math.sin(angle) * radius * RADIUS,
    });
  }
}

const portalOpen = () => screen.queryByText("Portal") !== null;

beforeEach(() => {
  vi.useFakeTimers({ now: 10_000 });
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("Portrait", () => {
  it("opens the member portal after four quick taps and one circle around his face", () => {
    const canvas = renderPortrait();
    tap(canvas, [0, 500, 600, 600]);
    // The taps alone do nothing, and the page shows no sign of what comes next.
    expect(portalOpen()).toBe(false);
    expect(canvas).not.toHaveAttribute("title");
    trace(canvas, { from: 0, to: 180 });
    expect(portalOpen()).toBe(false);
    // Off the portrait too: the ring around his face is wider than the canvas.
    trace(window, { from: 200, to: 320 });
    expect(portalOpen()).toBe(true);
  });

  it("counts a circle either way round, with some slack", () => {
    const canvas = renderPortrait();
    tap(canvas, [0, 300, 300, 300]);
    trace(canvas, { from: 90, to: -230, radius: 1.4 });
    expect(portalOpen()).toBe(true);
  });

  it("does nothing for a circle without the taps, or after a slow tap", () => {
    const canvas = renderPortrait();
    trace(canvas);
    expect(portalOpen()).toBe(false);
    tap(canvas, [0, 500, 800, 600, 600]);
    expect(canvas.style.touchAction).toBe("manipulation");
    tap(canvas, [600]);
    expect(canvas.style.touchAction).toBe("none");
    trace(canvas);
    expect(portalOpen()).toBe(true);
  });

  it("forgets the taps when the circle takes too long", () => {
    const canvas = renderPortrait();
    tap(canvas, [0, 300, 300, 300]);
    trace(canvas, { from: 0, to: 200 });
    vi.advanceTimersByTime(6000);
    trace(canvas, { from: 220, to: 400 });
    expect(portalOpen()).toBe(false);
  });

  it("forgets the taps when the pointer leaves the ring for long", () => {
    const canvas = renderPortrait();
    tap(canvas, [0, 300, 300, 300]);
    trace(canvas, { from: 0, to: 120 });
    // A short stray, out past the ring and back, is fine.
    trace(canvas, { from: 140, to: 160, radius: 2.2 });
    trace(canvas, { from: 180, to: 220 });
    // In the middle of his face for a second is too long.
    trace(canvas, { from: 220, to: 220, radius: 0.1 });
    vi.advanceTimersByTime(1000);
    trace(canvas, { from: 220, to: 220, radius: 0.1 });
    trace(canvas, { from: 240, to: 400 });
    expect(portalOpen()).toBe(false);

    tap(canvas, [600, 300, 300, 300]);
    trace(canvas, { from: 0, to: 120 });
    trace(canvas, { from: 140, to: 160, radius: 2.2 });
    trace(canvas, { from: 180, to: 340 });
    expect(portalOpen()).toBe(true);
  });

  it("holds the page still under a finger tracing the circle, and only then", () => {
    const canvas = renderPortrait();
    const drag = () => {
      const move = new Event("touchmove", { bubbles: true, cancelable: true });
      canvas.dispatchEvent(move);
      return move.defaultPrevented;
    };
    // Quick taps would zoom the page on phones instead of counting.
    expect(canvas.style.touchAction).toBe("manipulation");
    expect(drag()).toBe(false);
    tap(canvas, [0, 300, 300, 300]);
    expect(canvas.style.touchAction).toBe("none");
    expect(drag()).toBe(true);
    trace(canvas, { type: "touch" });
    expect(portalOpen()).toBe(true);
  });

  it("lets the page scroll again once the time runs out", () => {
    const canvas = renderPortrait();
    tap(canvas, [0, 300, 300, 300]);
    expect(canvas.style.touchAction).toBe("none");
    vi.advanceTimersByTime(6000);
    expect(canvas.style.touchAction).toBe("manipulation");
    expect(canvas.style.cursor).toBe("");
  });
});
