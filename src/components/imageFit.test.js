import { describe, expect, it } from "vitest";
import { BEIGE, DARK, MID, imageFit } from "./imageFit";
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

  it("fills the box with a photo, tall ones too", () => {
    expect(imageFit({ width: 1200, height: 800, pixels: photo() })).toEqual({
      mode: "cover",
      background: null,
    });
    expect(imageFit({ width: 1920, height: 1080, box: 1, pixels: photo() }).mode).toBe("cover");
    expect(imageFit({ width: 600, height: 1600, pixels: photo() }).mode).toBe("cover");
  });

  it("shows a banner on a busy background whole, on its edges' mean color", () => {
    const fit = imageFit({ width: 3000, height: 600, pixels: photo() });
    expect(fit.mode).toBe("contain");
    expect(fit.background).toMatch(/^#[0-9a-f]{6}$/);
  });

  it("fills the box with a logo the crop leaves whole, whatever its shape", () => {
    // Letters with room on both sides, from 12% to 88% of the width.
    const roomy = paintPixels(64, 64, (x, y) =>
      y >= 18 && y < 46 && x >= 8 && x < 56 && x % 6 < 4 ? WHITE : CLEAR,
    );
    expect(imageFit({ width: 1200, height: 790, pixels: roomy })).toEqual({
      mode: "cover",
      background: DARK,
    });
    expect(imageFit({ width: 1000, height: 560, pixels: roomy }).mode).toBe("cover");
    expect(imageFit({ width: 1000, height: 400, pixels: roomy }).mode).toBe("contain");
    // Letters that run edge to edge are shown whole even near the box's shape.
    expect(imageFit({ width: 1200, height: 790, pixels: wordmark(WHITE) }).mode).toBe("contain");
    // An image taller than the box loses only its top and bottom, which the letters clear.
    expect(imageFit({ width: 1000, height: 770, pixels: wordmark(NEAR_BLACK) }).mode).toBe("cover");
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
    const roomy = paintPixels(64, 64, (x, y) =>
      y >= 18 && y < 46 && x >= 8 && x < 56 && x % 6 < 4 ? WHITE : CLEAR,
    );
    expect(imageFit({ width: 900, height: 360, box: 640 / 260, pixels: roomy })).toEqual({
      mode: "cover",
      background: DARK,
    });
    expect(imageFit({ width: 900, height: 360, box: 1, pixels: roomy }).mode).toBe("contain");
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

  it("shows an image with no size whole", () => {
    expect(imageFit({ width: 0, height: 0 })).toEqual({ mode: "contain", background: BEIGE });
    expect(imageFit({ width: Number.NaN, height: 10, pixels: wordmark(WHITE) })).toEqual({
      mode: "contain",
      background: DARK,
    });
  });
});

describe("imageFit, logos a reviewer found", () => {
  // Dark letters (vertical bars) from 2% to 98% of the width, on white.
  const edgeToEdge = paintPixels(64, 64, (x, y) =>
    y >= 26 && y < 38 && x >= 1 && x <= 62 && x % 4 < 3 ? NEAR_BLACK : WHITE,
  );

  it("shows a wordmark that runs edge to edge whole, even near the box's shape", () => {
    // 1700 x 1000 in a 3:2 box: filling it cuts about 6% off each side.
    expect(imageFit({ width: 1700, height: 1000, pixels: edgeToEdge })).toEqual({
      mode: "contain",
      background: "#ffffff",
    });
  });

  it("shows Crescendo's card whole in the square phone box", () => {
    // 690 x 618, white letters across almost all of a black card.
    const crescendo = paintPixels(64, 64, (x, y) =>
      y >= 28 && y < 36 && x >= 2 && x <= 61 && x % 5 < 3 ? WHITE : [0, 0, 0, 255],
    );
    expect(imageFit({ width: 690, height: 618, box: 1, pixels: crescendo })).toEqual({
      mode: "contain",
      background: "#000000",
    });
  });

  it("shows a logo whole when filling would press it against the box's sides", () => {
    // TalentTap's card, 1096 x 810: letters from 16% to 84% of the width. A square box keeps
    // the middle 74%, so the letters would touch its sides.
    const pressed = paintPixels(64, 64, (x, y) =>
      y >= 28 && y < 36 && x >= 10 && x <= 53 && x % 4 < 3 ? [110, 80, 230, 255] : WHITE,
    );
    expect(imageFit({ width: 1096, height: 810, box: 1, pixels: pressed }).mode).toBe("contain");
    expect(imageFit({ width: 1096, height: 810, pixels: pressed }).mode).toBe("cover");
  });

  // Light letters in the middle of a 3:1 banner on a horizontal brand gradient.
  const gradient = paintPixels(64, 64, (x, y) =>
    y >= 24 && y < 40 && x >= 6 && x < 58 && x % 5 < 3
      ? WHITE
      : [40 + x * 2.5, 90 - x * 0.5, 200 - x * 1.2, 255],
  );

  it("shows a wordmark on a gradient whole, in 3:2 and square boxes", () => {
    for (const box of [3 / 2, 1]) {
      const fit = imageFit({ width: 1200, height: 400, box, pixels: gradient });
      expect(fit.mode).toBe("contain");
      expect(fit.background).toMatch(/^#[0-9a-f]{6}$/);
    }
  });

  it("shows a wordmark on a soft white to gray gradient whole", () => {
    const soft = paintPixels(64, 64, (x, y) =>
      y >= 22 && y < 42 && x >= 4 && x < 60 && x % 5 < 3
        ? NEAR_BLACK
        : [255 - y * 0.9, 255 - y * 0.9, 255 - y * 0.8, 255],
    );
    for (const box of [3 / 2, 1]) {
      expect(imageFit({ width: 1200, height: 300, box, pixels: soft }).mode).toBe("contain");
    }
  });

  it("shows a wordmark in a thin colored frame whole", () => {
    const red = [200, 30, 40, 255];
    const framed = paintPixels(64, 64, (x, y) => {
      // The frame's inner pixel is blended with the white, as a scaled-down image's is.
      if (y < 1 || y > 62 || x < 1 || x > 62) return red;
      if (y < 2 || y > 61 || x < 2 || x > 61) return [228, 142, 147, 255];
      return y >= 24 && y < 40 && x >= 6 && x < 58 && x % 5 < 3 ? NEAR_BLACK : WHITE;
    });
    for (const box of [3 / 2, 1]) {
      expect(imageFit({ width: 1200, height: 300, box, pixels: framed }).mode).toBe("contain");
    }
  });

  it("puts a two-tone mark on a tile both of its parts read on", () => {
    // A black square icon on the left, white letters on the right, on transparency.
    const twoTone = paintPixels(64, 64, (x, y) => {
      if (y >= 20 && y < 44 && x >= 4 && x < 20) return [0, 0, 0, 255];
      if (y >= 26 && y < 38 && x >= 24 && x < 60 && x % 4 < 3) return WHITE;
      return CLEAR;
    });
    const fit = imageFit({ width: 1200, height: 300, pixels: twoTone });
    expect(fit.mode).toBe("contain");
    expect(fit.background).toBe(MID);
    expect([BEIGE, DARK]).not.toContain(fit.background);
  });

  it("keeps a one-tone mark on the beige or the dark tile", () => {
    expect(imageFit({ width: 900, height: 169, pixels: wordmark(WHITE) }).background).toBe(DARK);
    expect(imageFit({ width: 900, height: 169, pixels: wordmark(NEAR_BLACK) }).background).toBe(
      BEIGE,
    );
  });

  it("shows a tiny image at no more than twice its size, centered", () => {
    const tiny = paintPixels(24, 24, (x, y) =>
      x > 4 && x < 20 && y > 4 && y < 20 ? [200, 20, 20, 255] : WHITE,
    );
    expect(
      imageFit({ width: 24, height: 24, box: 1, boxWidth: 180, boxHeight: 180, pixels: tiny }),
    ).toEqual({ mode: "contain", background: "#ffffff", size: { width: 48, height: 48 } });
    // A photo too small for its box sits on the beige.
    expect(
      imageFit({ width: 40, height: 30, boxWidth: 300, boxHeight: 200, pixels: photo() }),
    ).toEqual({ mode: "contain", background: BEIGE, size: { width: 80, height: 60 } });
    // Big enough: filled or contained as usual, with no size.
    expect(
      imageFit({ width: 400, height: 300, boxWidth: 300, boxHeight: 200, pixels: photo() }),
    ).toEqual({ mode: "cover", background: null });
  });

  it("decides from the pixels alone when the image reports no size", () => {
    expect(imageFit({ width: 0, height: 0, pixels: wordmark(WHITE) })).toEqual({
      mode: "contain",
      background: DARK,
    });
    expect(imageFit({ width: 0, height: 0 })).toEqual({ mode: "contain", background: BEIGE });
  });
});
