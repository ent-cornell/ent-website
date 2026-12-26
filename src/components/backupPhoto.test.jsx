import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { backupPhoto } from "./backupPhoto";

function photoOf(slug) {
  render(
    <div onErrorCapture={backupPhoto}>
      <a href={`/brothers/${slug}`}>
        <img src="/missing.webp" alt="Portrait" />
      </a>
    </div>,
  );
  return screen.getByRole("img", { name: "Portrait" });
}

describe("backupPhoto", () => {
  it("shows the emblem when a photo doesn't load, and stops there", () => {
    const photo = photoOf("ada-example");
    fireEvent.error(photo);
    expect(photo).toHaveAttribute("src", "/emblem.svg");
    expect(photo).toHaveClass("m-card-emblem");
    // The emblem failing too must not start a loop.
    fireEvent.error(photo);
    expect(photo).toHaveAttribute("src", "/emblem.svg");
  });

  it("tries the site's own photo of that brother first", () => {
    const photo = photoOf("lina-bhatia");
    fireEvent.error(photo);
    expect(photo).toHaveAttribute("src", "/headshots-fall2026/LinaBhatia-HeadshotFA26.webp");
    fireEvent.error(photo);
    expect(photo).toHaveAttribute("src", "/emblem.svg");
  });
});
