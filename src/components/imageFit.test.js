import { describe, expect, it } from "vitest";
import { BEIGE, DARK, imageFit } from "./imageFit";
import { paintPixels, photo, wordmark } from "../test/images";

const WHITE = [255, 255, 255, 255];
const NEAR_BLACK = [20, 20, 20, 255];
const GREEN = [2, 92, 41, 255];
const CLEAR = [0, 0, 0, 0];

describe("imageFit", () => {
  it("shows a light wordmark on transparency whole, on the dark tile", () => {
    expect(imageFit({ width: 900, height: 169, pixels: wordmark(WHITE) })).toEqual({
      mode: "contain",
      background: DARK,
    });
  });

  it("shows a dark wordmark on transparency whole, on the beige", () => {
    expect(imageFit({ width: 900, height: 156, pixels: wordmark(NEAR_BLACK) })).toEqual({
      mode: "contain",
      background: BEIGE,
    });
  });

  it("keeps a colored mark that reads on the beige there", () => {
    const pink = [222, 70, 111, 255];
    expect(imageFit({ width: 900, height: 274, pixels: wordmark(pink) }).background).toBe(BEIGE);
  });

  it("shows a logo on its own solid color whole, on that color", () => {
    expect(imageFit({ width: 770, height: 167, pixels: wordmark(WHITE, GREEN) })).toEqual({
      mode: "contain",
      background: "#025c29",
    });
  });

  it("fills the box with a square logo whose mark the crop leaves whole", () => {
    // A badge in the middle third of a white square, and a speck in a corner the crop cuts.
    const badge = paintPixels(64, 64, (x, y) =>
      (x > 12 && x < 52 && y > 26 && y < 38) || (x === 60 && y === 62) ? NEAR_BLACK : WHITE,
    );
    expect(imageFit({ width: 1080, height: 1080, pixels: badge })).toEqual({
      mode: "cover",
      background: "#ffffff",
    });
  });

  it("shows a square logo whole when the crop would cut its mark", () => {
    const tall = paintPixels(64, 64, (x, y) =>
      x > 24 && x < 40 && y > 4 && y < 60 ? NEAR_BLACK : WHITE,
    );
    expect(imageFit({ width: 1000, height: 1000, pixels: tall }).mode).toBe("contain");
  });

  it("shows a tall logo whole too", () => {
    const column = paintPixels(64, 64, (x, y) =>
      x >= 20 && x < 44 && y % 6 < 4 ? NEAR_BLACK : CLEAR,
    );
    expect(imageFit({ width: 200, height: 900, pixels: column })).toEqual({
      mode: "contain",
      background: BEIGE,
    });
  });

  it("fills the box with a photo of any shape", () => {
    expect(imageFit({ width: 1200, height: 800, pixels: photo() })).toEqual({
      mode: "cover",
      background: null,
    });
    expect(imageFit({ width: 3000, height: 600, pixels: photo() }).mode).toBe("cover");
    expect(imageFit({ width: 600, height: 1600, pixels: photo() }).mode).toBe("cover");
  });

  it("fills the box with an image near its shape, on a tile when it is a mark on transparency", () => {
    expect(imageFit({ width: 1200, height: 790, pixels: wordmark(WHITE) })).toEqual({
      mode: "cover",
      background: DARK,
    });
    // About 15% either way still fills it.
    expect(imageFit({ width: 1000, height: 590, pixels: wordmark(NEAR_BLACK) }).mode).toBe("cover");
    expect(imageFit({ width: 1000, height: 770, pixels: wordmark(NEAR_BLACK) }).mode).toBe("cover");
    expect(imageFit({ width: 1000, height: 560, pixels: wordmark(NEAR_BLACK) }).mode).toBe(
      "contain",
    );
  });

  it("shows a logo cut close whole even near the box's shape, so it gets room", () => {
    // Light strokes from top to bottom, the first on the left edge: a mark that runs into three
    // edges, as a wordmark trimmed to its letters does.
    const trimmed = paintPixels(64, 64, (x) => (x % 8 < 2 ? WHITE : NEAR_BLACK));
    expect(imageFit({ width: 708, height: 486, pixels: trimmed })).toEqual({
      mode: "contain",
      background: "#141414",
    });
  });

  it("measures against the box it is given", () => {
    // A 640 x 260 banner, as in the venture dialog: a 2.5:1 wordmark is close to its shape.
    expect(imageFit({ width: 900, height: 360, box: 640 / 260, pixels: wordmark(WHITE) })).toEqual({
      mode: "cover",
      background: DARK,
    });
  });

  it("handles tiny and huge images", () => {
    // Drawn on the sample canvas, a 3 x 1 image is as many pixels as any other.
    expect(imageFit({ width: 3, height: 1, pixels: wordmark(WHITE) }).mode).toBe("contain");
    expect(imageFit({ width: 40000, height: 4000, pixels: wordmark(NEAR_BLACK) }).mode).toBe(
      "contain",
    );
    // A sample of one or two pixels is all edge.
    const dot = paintPixels(1, 1, () => WHITE);
    expect(imageFit({ width: 1, height: 1, pixels: dot })).toEqual({
      mode: "cover",
      background: "#ffffff",
    });
    // Nothing but transparency: nothing to cut, so it fills the box, on the beige.
    const clear = paintPixels(2, 2, () => CLEAR);
    expect(imageFit({ width: 10, height: 1, pixels: clear })).toEqual({
      mode: "cover",
      background: BEIGE,
    });
  });

  it("falls back to the shape when the pixels can't be read", () => {
    expect(imageFit({ width: 900, height: 156 })).toEqual({ mode: "contain", background: BEIGE });
    expect(
      imageFit({
        width: 900,
        height: 156,
        pixels: { data: new Uint8ClampedArray(4), width: 8, height: 8 },
      }),
    ).toEqual({
      mode: "contain",
      background: BEIGE,
    });
    expect(imageFit({ width: 1200, height: 820, pixels: null })).toEqual({
      mode: "cover",
      background: null,
    });
  });

  it("fills the box when the image has no size", () => {
    expect(imageFit({ width: 0, height: 0 })).toEqual({ mode: "cover", background: null });
    expect(imageFit({ width: Number.NaN, height: 10, pixels: wordmark(WHITE) }).mode).toBe("cover");
  });
});
