import { fireEvent, render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import Year from "./Year";

// The strip runs on animation frames once it is on screen: both are stubbed, so each test
// steps the frames by hand, 50 ms apart.
let frames = [];
let clock = 0;
const run = (count) => {
  for (let i = 0; i < count; i++) {
    clock += 50;
    for (const tick of frames.splice(0)) tick(clock);
  }
};

beforeEach(() => {
  frames = [];
  vi.stubGlobal("requestAnimationFrame", (tick) => frames.push(tick));
  vi.stubGlobal("cancelAnimationFrame", () => {});
  vi.stubGlobal(
    "IntersectionObserver",
    class {
      constructor(callback) {
        this.callback = callback;
      }
      observe() {
        this.callback([{ isIntersecting: true }]);
      }
      disconnect() {}
    },
  );
});

afterEach(() => vi.unstubAllGlobals());

function openStrip() {
  const { container } = render(<Year />);
  clock = performance.now() + 10_000;
  return container.querySelector(".fh-year-strip");
}

describe("Year", () => {
  it("slides by itself, holds still under a resting mouse and carries on when it leaves", () => {
    const strip = openStrip();
    run(5);
    const moved = strip.scrollLeft;
    expect(moved).toBeGreaterThan(0);

    fireEvent.pointerEnter(strip, { pointerType: "mouse" });
    run(5);
    expect(strip.scrollLeft).toBe(moved);

    fireEvent.pointerLeave(strip, { pointerType: "mouse" });
    run(5);
    expect(strip.scrollLeft).toBeGreaterThan(moved);
  });

  it("is held only by a mouse, not by a finger passing over it", () => {
    const strip = openStrip();
    fireEvent.pointerEnter(strip, { pointerType: "touch" });
    run(5);
    expect(strip.scrollLeft).toBeGreaterThan(0);
  });
});
