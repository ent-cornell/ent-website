import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import VentureImage from "./VentureImage";
import { loadImage, mockCanvas, wordmark } from "../test/images";

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

const NAME = <span>Ledgerly</span>;

describe("VentureImage", () => {
  it("shows the fallback when there is no image", () => {
    render(<VentureImage src={null} fallback={NAME} />);
    expect(screen.getByText("Ledgerly")).toBeInTheDocument();
    expect(screen.queryByRole("img")).not.toBeInTheDocument();
  });

  it("shows an image still undecided after a while, so none stays hidden", () => {
    vi.useFakeTimers();
    render(<VentureImage src="/ventures/logos/slow.webp" alt="Slow" />);
    const image = screen.getByRole("img", { name: "Slow" });
    expect(image).not.toHaveClass("is-shown");
    act(() => vi.advanceTimersByTime(2500));
    expect(image).toHaveClass("is-shown");
    expect(image).not.toHaveAttribute("data-fit");
  });

  it("never reads an image from another origin, and goes by its shape", () => {
    const canvas = mockCanvas(wordmark([255, 255, 255, 255]));
    render(<VentureImage src="https://elsewhere.example.com/logo.png" alt="Elsewhere" />);
    const image = screen.getByRole("img", { name: "Elsewhere" });
    loadImage(image, 900, 156);
    expect(canvas.getContext).not.toHaveBeenCalled();
    expect(image).toHaveClass("is-shown", "is-contain");
    expect(image).toHaveStyle({ backgroundColor: "#f6efe9" });
  });

  it("shows the image when the canvas has no 2D context", () => {
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null);
    render(<VentureImage src="/ventures/logos/wide.webp" alt="Wide" />);
    const image = screen.getByRole("img", { name: "Wide" });
    loadImage(image, 1200, 800);
    expect(image).toHaveAttribute("data-fit", "cover");
    expect(image).toHaveClass("is-shown");
  });

  it("decides again when its box changes shape", () => {
    let resized;
    vi.stubGlobal(
      "ResizeObserver",
      class {
        constructor(callback) {
          resized = callback;
        }
        observe() {}
        disconnect() {}
      },
    );
    mockCanvas(wordmark([20, 20, 20, 255]));
    render(<VentureImage src="/ventures/logos/wide.webp" alt="Wide" />);
    const image = screen.getByRole("img", { name: "Wide" });
    const size = (width, height) => {
      Object.defineProperty(image, "clientWidth", { value: width, configurable: true });
      Object.defineProperty(image, "clientHeight", { value: height, configurable: true });
    };
    size(300, 200);
    loadImage(image, 1340, 1000);
    // Close to a 3:2 box, it fills it.
    expect(image).toHaveAttribute("data-fit", "cover");
    // In a square box, filling it would cut the wordmark.
    size(168, 168);
    act(() => resized());
    expect(image).toHaveAttribute("data-fit", "contain");
    vi.unstubAllGlobals();
  });

  it("decides again for a new image, and tries a new one after a failure", () => {
    mockCanvas(wordmark([255, 255, 255, 255]));
    const { rerender } = render(<VentureImage src="/a.webp" alt="Logo" fallback={NAME} />);
    loadImage(screen.getByRole("img"), 900, 169);
    expect(screen.getByRole("img")).toHaveClass("is-contain");

    rerender(<VentureImage src="/b.webp" alt="Logo" fallback={NAME} />);
    expect(screen.getByRole("img")).not.toHaveClass("is-shown");
    fireEvent.error(screen.getByRole("img"));
    expect(screen.getByText("Ledgerly")).toBeInTheDocument();

    rerender(<VentureImage src="/c.webp" alt="Logo" fallback={NAME} />);
    expect(screen.getByRole("img")).toHaveAttribute("src", "/c.webp");
  });

  it("shows a tiny image at twice its size, centered in its box", () => {
    mockCanvas(wordmark([20, 20, 20, 255]));
    render(<VentureImage src="/tiny.png" alt="Tiny" box={1} />);
    const image = screen.getByRole("img", { name: "Tiny" });
    Object.defineProperty(image, "clientWidth", { value: 180, configurable: true });
    Object.defineProperty(image, "clientHeight", { value: 180, configurable: true });
    loadImage(image, 24, 12);
    expect(image).toHaveAttribute("data-fit", "contain");
    expect(image).toHaveClass("is-small");
    expect(image.style.getPropertyValue("--venture-image-small-x")).toBe("66px");
    expect(image.style.getPropertyValue("--venture-image-small-y")).toBe("78px");
  });
});
