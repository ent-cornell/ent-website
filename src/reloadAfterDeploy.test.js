import { describe, expect, it, vi } from "vitest";
import { reloadAfterDeploy } from "./reloadAfterDeploy";

// A tab to listen on, with jsdom's sessionStorage (or one that refuses) and a reload to count.
const tab = (storage = sessionStorage) =>
  Object.assign(new EventTarget(), { sessionStorage: storage, location: { reload: vi.fn() } });
const oldBuildFileGone = () => new Event("vite:preloadError");

describe("reloadAfterDeploy", () => {
  it("reloads once when a file of the old build is gone, and again after a later deploy", () => {
    const win = tab();
    let now = 1_000_000;
    reloadAfterDeploy(win, () => now);

    win.dispatchEvent(oldBuildFileGone());
    expect(win.location.reload).toHaveBeenCalledTimes(1);

    // The reloaded page fails too, as after a broken deploy: no reload loop.
    now += 2_000;
    win.dispatchEvent(oldBuildFileGone());
    expect(win.location.reload).toHaveBeenCalledTimes(1);

    now += 60_000;
    win.dispatchEvent(oldBuildFileGone());
    expect(win.location.reload).toHaveBeenCalledTimes(2);
  });

  it("leaves the page as it is when the tab can't remember that it reloaded", () => {
    const refuse = () => {
      throw new Error("storage is off");
    };
    const win = tab({ getItem: refuse, setItem: refuse });
    reloadAfterDeploy(win);

    win.dispatchEvent(oldBuildFileGone());
    expect(win.location.reload).not.toHaveBeenCalled();
  });
});
