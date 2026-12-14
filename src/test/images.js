// Made-up images for the venture image tests: pixels painted by a function, a canvas that
// returns them (jsdom has none), and an <img> that "loads" at a given size.
import { fireEvent } from "@testing-library/react";
import { vi } from "vitest";

/** ImageData-like pixels: paint(x, y) gives [r, g, b, a] for each one. */
export function paintPixels(width, height, paint) {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) data.set(paint(x, y), (y * width + x) * 4);
  }
  return { data, width, height };
}

const CLEAR = [0, 0, 0, 0];

/** A wordmark cut close: letters (vertical bars) across the middle band, edge to edge. */
export const wordmark = (rgba, background = CLEAR) =>
  paintPixels(64, 64, (x, y) => (y >= 18 && y < 46 && x % 6 < 4 ? rgba : background));

/** A photo: no two neighbors alike, edges included. */
export const photo = () =>
  paintPixels(64, 64, (x, y) => [
    (x * 37 + y * 11) % 256,
    (x * 7 + y * 53) % 256,
    (x * y) % 256,
    255,
  ]);

/** The canvas hands back these pixels, or throws as a canvas tainted by another origin does. */
export function mockCanvas(pixels) {
  const drawImage = vi.fn();
  const getImageData = vi.fn(() => {
    if (!pixels) throw new DOMException("The canvas has been tainted.", "SecurityError");
    return pixels;
  });
  const getContext = vi
    .spyOn(HTMLCanvasElement.prototype, "getContext")
    .mockImplementation(() => ({ drawImage, getImageData }));
  return { getContext, drawImage, getImageData };
}

/** The image finishes loading at its natural width x height. */
export function loadImage(image, width, height) {
  Object.defineProperty(image, "naturalWidth", { value: width, configurable: true });
  Object.defineProperty(image, "naturalHeight", { value: height, configurable: true });
  fireEvent.load(image);
}
