// How a venture's image fills its box (3:2 on the cards), decided once the image loads.
// VentureImage.jsx draws the image on a small canvas and passes its pixels here.
//
// - A photo (an edge of many colors) fills the box (cover), unless it is a wide banner (2.4:1
//   or wider, and 1.6 times the box's shape or more): that is shown whole on its edges' mean
//   color, as a wordmark on a busy background would be.
// - A logo on a transparent background sits on a tile its mark reads on: the cards' beige for
//   dark marks, the site's near-black for light ones, and a mid gray for a mark with both
//   light and dark parts.
// - A logo on its own background sits on that color, so the tile looks like the logo's own
//   background. That background is one solid color, or smooth along every side (a gradient, a
//   thin frame); then the tile is the edges' mean color.
// - A logo fills the box only when filling cuts nothing off the mark; otherwise it is shown
//   whole (contain), with even padding around it. A logo cut close (its mark runs into three or
//   four of its edges) is always shown whole, so the padding gives it room.
// - An image that would be blown up more than twice its size is shown at twice its size,
//   centered on its tile, when the box's size is known.
// - Pixels that can't be read (another origin, an error) leave only the shape: an image far
//   from the box's shape is shown whole on the beige. An image with no size is judged by its
//   pixels alone, and always shown whole.

export const BEIGE = "#f6efe9";
export const DARK = "#111111";
// The tile for a mark with light and dark parts: a contrast of about 4.5 with black and white.
export const MID = "#767676";

// How far the image's shape may be from the box's, as a ratio, and still fill it whatever it
// shows: filling cuts off at most about 7% on each side.
const NEAR_SHAPE = 1.15;
// The edge ring is this share of the sample's shorter side (at least one pixel).
const RING = 0.04;
// Below this alpha a pixel counts as transparent; at or above OPAQUE, as part of the image.
const CLEAR = 24;
const OPAQUE = 128;
// A logo on transparency: at least this share of the edge ring is transparent.
const CLEAR_EDGES = 0.5;
// A logo on its own background: this share of the edge ring is within FLAT of one color, or
// a smaller share and three of the four corners. Wordmarks cut close touch the edges a lot; a
// photo's darkest or brightest parts are rarely that flat.
const SOLID_EDGES = 0.6;
const SOLID_EDGES_WITH_CORNERS = 0.45;
const FLAT = 24;
// A pixel this close to the background is background, not part of the mark.
const MATCH = 48;
// Filling the box keeps this share of the part it shows clear of the mark, and may cut off
// no more than CUT of the mark's pixels (a speck such as a stray icon in a corner).
const MARGIN = 0.05;
const CUT = 0.01;
// A mark pixel under this contrast with its tile is lost on it (a saturated color still reads
// at a lower contrast than a gray, so this stays low). A tile may lose this share of the mark
// (stray antialiased pixels); past that, the tile that loses the least is used.
const LEGIBLE = 1.5;
const LOST = 0.1;
// Along a side of a logo's own background, neighbors this far apart are a step, not a smooth
// change; a side with no more than ROUGH of its steps is smooth.
const STEP = 16;
const ROUGH = 0.1;
// A photo this wide (and this many times the box's shape) is more likely a banner wordmark.
const BANNER = 2.4;
const FAR_SHAPE = 1.6;
// Shown whole, a logo is padded by this share of the box's width (VentureImage.css), and never
// blown up past MAX_SCALE times its size.
const PAD = 0.08;
const MAX_SCALE = 2;

const COVER = Object.freeze({ mode: "cover", background: null });

function channel(value) {
  const v = value / 255;
  return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
}

function luminance(r, g, b) {
  return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
}

function contrast(a, b) {
  return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
}

const hexLuminance = (hex) =>
  luminance(
    parseInt(hex.slice(1, 3), 16),
    parseInt(hex.slice(3, 5), 16),
    parseInt(hex.slice(5, 7), 16),
  );

const BEIGE_LUMINANCE = hexLuminance(BEIGE);
const DARK_LUMINANCE = hexLuminance(DARK);
const MID_LUMINANCE = hexLuminance(MID);

const toHex = (rgb) => `#${rgb.map((v) => Math.round(v).toString(16).padStart(2, "0")).join("")}`;

const distance = (data, i, rgb) =>
  Math.hypot(data[i] - rgb[0], data[i + 1] - rgb[1], data[i + 2] - rgb[2]);

/** Whether pixels looks like ImageData: RGBA bytes for width x height pixels. */
function readable(pixels) {
  return Boolean(
    pixels &&
    Number.isInteger(pixels.width) &&
    Number.isInteger(pixels.height) &&
    pixels.width > 0 &&
    pixels.height > 0 &&
    pixels.data?.length >= pixels.width * pixels.height * 4,
  );
}

/** The index in data of every pixel in the ring along the sample's edges. */
function edgeIndexes({ width, height }) {
  const ring = Math.max(1, Math.round(Math.min(width, height) * RING));
  const edge = [];
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      if (x >= ring && x < width - ring && y >= ring && y < height - ring) continue;
      edge.push((y * width + x) * 4);
    }
  }
  return edge;
}

/** The color most of the edge shares, as [r, g, b], or null when the edge has no such color. */
function edgeColor({ data, width, height }, edge) {
  const buckets = new Map();
  for (const i of edge) {
    if (data[i + 3] < OPAQUE) continue;
    const key = (data[i] >> 5) * 64 + (data[i + 1] >> 5) * 8 + (data[i + 2] >> 5);
    const bucket = buckets.get(key);
    if (bucket) bucket.push(i);
    else buckets.set(key, [i]);
  }
  let biggest = [];
  for (const bucket of buckets.values()) if (bucket.length > biggest.length) biggest = bucket;
  if (!biggest.length) return null;
  const rgb = [0, 1, 2].map(
    (c) => biggest.reduce((sum, i) => sum + data[i + c], 0) / biggest.length,
  );
  const matches = (i) => data[i + 3] >= OPAQUE && distance(data, i, rgb) <= FLAT;
  const share = edge.filter(matches).length / edge.length;
  const corners = [0, width - 1, (height - 1) * width, height * width - 1]
    .map((pixel) => pixel * 4)
    .filter(matches).length;
  return share >= SOLID_EDGES || (share >= SOLID_EDGES_WITH_CORNERS && corners >= 3) ? rgb : null;
}

/**
 * The mark: the pixels that are opaque and, on a background (backgroundAt(x, y) gives its
 * [r, g, b] there), not that color. Returns where each one sits ([x, y] as shares of the
 * image, at its center) and the luminance of each opaque one.
 */
function markOf({ data, width, height }, backgroundAt) {
  const points = [];
  const luminances = [];
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const i = (y * width + x) * 4;
      if (data[i + 3] < (backgroundAt ? OPAQUE : CLEAR)) continue;
      if (backgroundAt && distance(data, i, backgroundAt(x, y)) <= MATCH) continue;
      points.push([(x + 0.5) / width, (y + 0.5) / height]);
      if (data[i + 3] >= OPAQUE) luminances.push(luminance(data[i], data[i + 1], data[i + 2]));
    }
  }
  return { points, luminances };
}

/** The pixels along each side of the sample, from one corner to the other, as data indexes. */
function sidesOf({ width, height }) {
  const row = (y) => Array.from({ length: width }, (_, x) => (y * width + x) * 4);
  const column = (x) => Array.from({ length: height }, (_, y) => (y * width + x) * 4);
  return { top: row(0), bottom: row(height - 1), left: column(0), right: column(width - 1) };
}

/**
 * A background that changes smoothly along every side (a gradient, a thin frame), as a
 * function giving its [r, g, b] at (x, y), blended in from the four sides; or null when a side
 * is transparent or has steps in it, as a photo's sides do.
 */
function smoothBackground(pixels) {
  const { data, width, height } = pixels;
  if (width < 3 || height < 3) return null;
  const sides = sidesOf(pixels);
  for (const side of Object.values(sides)) {
    if (side.some((i) => data[i + 3] < OPAQUE)) return null;
    let steps = 0;
    for (let k = 1; k < side.length; k += 1) {
      if (
        distance(data, side[k], [data[side[k - 1]], data[side[k - 1] + 1], data[side[k - 1] + 2]]) >
        STEP
      )
        steps += 1;
    }
    if (steps / (side.length - 1) > ROUGH) return null;
  }
  const at = (i, c) => data[i + c];
  const { top, bottom, left, right } = sides;
  return (x, y) => {
    const u = x / (width - 1);
    const v = y / (height - 1);
    return [0, 1, 2].map(
      (c) =>
        (1 - v) * at(top[x], c) +
        v * at(bottom[x], c) +
        (1 - u) * at(left[y], c) +
        u * at(right[y], c) -
        ((1 - u) * (1 - v) * at(top[0], c) +
          u * (1 - v) * at(top[width - 1], c) +
          (1 - u) * v * at(bottom[0], c) +
          u * v * at(bottom[width - 1], c)),
    );
  };
}

/** The mean color of the edge ring's opaque pixels, as [r, g, b], or null when it has none. */
function meanColor({ data }, edge) {
  const opaque = edge.filter((i) => data[i + 3] >= OPAQUE);
  if (!opaque.length) return null;
  return [0, 1, 2].map((c) => opaque.reduce((sum, i) => sum + data[i + c], 0) / opaque.length);
}

/** Whether the mark runs into the image's edges on three sides or more: a logo cut close. */
function cutClose({ points }, { width, height }) {
  const sides = [
    points.some(([x]) => x < 1 / width),
    points.some(([x]) => x > 1 - 1 / width),
    points.some(([, y]) => y < 1 / height),
    points.some(([, y]) => y > 1 - 1 / height),
  ];
  return sides.filter(Boolean).length >= 3;
}

/**
 * Whether filling a box of shape `ratio` times the image's keeps the mark in view: no more
 * than a speck of it (CUT) falls outside the centered part filling keeps.
 */
function coverKeeps({ points }, ratio) {
  if (!points.length) return true;
  const wide = ratio > 1;
  const kept = wide ? 1 / ratio : ratio;
  const low = (1 - kept) / 2 + kept * MARGIN;
  const high = (1 + kept) / 2 - kept * MARGIN;
  const cut = points.filter(([x, y]) => (wide ? x : y) < low || (wide ? x : y) > high).length;
  return cut / points.length <= CUT;
}

/**
 * The tile for a mark on transparency: the beige or the near-black, whichever loses less of the
 * mark (the beige when neither loses any), or the mid gray when both lose much of it and the
 * gray loses less.
 */
function tileFor(luminances) {
  if (!luminances.length) return BEIGE;
  const lost = (tile) =>
    luminances.filter((l) => contrast(l, tile) < LEGIBLE).length / luminances.length;
  const beige = lost(BEIGE_LUMINANCE);
  const dark = lost(DARK_LUMINANCE);
  const best = beige <= dark ? BEIGE : DARK;
  const least = Math.min(beige, dark);
  return least > LOST && lost(MID_LUMINANCE) < least ? MID : best;
}

/** How the image fills the box, before its size is weighed against the box's. */
function fitOf(pixels, shape, box) {
  const ratio = shape / box;
  const near = ratio <= NEAR_SHAPE && ratio >= 1 / NEAR_SHAPE;
  if (!readable(pixels)) return near ? COVER : { mode: "contain", background: BEIGE };

  const edge = edgeIndexes(pixels);
  const clear = edge.filter((i) => pixels.data[i + 3] < CLEAR).length / edge.length;
  let mark;
  let background;
  if (clear >= CLEAR_EDGES) {
    mark = markOf(pixels, null);
    background = tileFor(mark.luminances);
  } else {
    const color = edgeColor(pixels, edge);
    const smooth = color ? null : smoothBackground(pixels);
    if (!color && !smooth) {
      // A photo, or a banner on a busy background.
      const banner = shape >= BANNER && ratio >= FAR_SHAPE;
      return banner ? { mode: "contain", background: toHex(meanColor(pixels, edge)) } : COVER;
    }
    mark = markOf(pixels, color ? () => color : smooth);
    background = toHex(color ?? meanColor(pixels, edge));
  }
  const fills = !cutClose(mark, pixels) && coverKeeps(mark, ratio);
  return { mode: fills ? "cover" : "contain", background };
}

/**
 * How an image of width x height fills a box of the given shape (width / height).
 * pixels is the image drawn on a small canvas (ImageData, or { data, width, height }), or null
 * when it can't be read. boxWidth and boxHeight, the box's size in CSS pixels, are optional.
 * Returns { mode, background }: mode is "cover" (fill the box) or "contain" (show it whole,
 * padded), and background the tile's color, or null for none. An image too small for the box
 * also gets size: { width, height }, the CSS pixels to show it at (twice its own).
 */
export function imageFit({ width, height, box = 3 / 2, pixels = null, boxWidth, boxHeight }) {
  if (!(box > 0)) return COVER;
  const sized = width > 0 && height > 0;
  if (!sized && !readable(pixels)) return { mode: "contain", background: BEIGE };
  const fit = fitOf(pixels, sized ? width / height : box, box);
  // With no size (an SVG with only a viewBox), how filling would crop it is unknown.
  if (!sized) return { mode: "contain", background: fit.background ?? BEIGE };
  if (!(boxWidth > 0 && boxHeight > 0)) return fit;
  const pad = boxWidth * PAD;
  const scale = Math.min((boxWidth - 2 * pad) / width, (boxHeight - 2 * pad) / height);
  if (scale <= MAX_SCALE) return fit;
  return {
    mode: "contain",
    background: fit.background ?? BEIGE,
    size: { width: width * MAX_SCALE, height: height * MAX_SCALE },
  };
}
