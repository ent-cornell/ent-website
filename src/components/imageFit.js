// How a venture's image fills its box (3:2 on the cards), decided once the image loads.
// VentureImage.jsx draws the image on a small canvas and passes its pixels here.
//
// - A photo (an edge of many colors) fills the box (cover), whatever its shape.
// - A logo on a transparent background sits on a tile it stands out on: the cards' beige for
//   dark marks, the site's near-black for light ones.
// - A logo on its own solid background sits on that color, so the tile looks like the logo's
//   own background.
// - A logo fills the box when its shape is within about 15% of the box's, or when filling cuts
//   nothing off the mark; otherwise it is shown whole (contain), with even padding around it.
//   A logo cut close (its mark runs into three or four of its edges) is always shown whole, so
//   the padding gives it room.
// - Pixels that can't be read (another origin, an error) leave only the shape: an image far
//   from the box's shape is shown whole on the beige.

export const BEIGE = "#f6efe9";
export const DARK = "#111111";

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
const MARGIN = 0.02;
const CUT = 0.03;
// A mark that has at least this contrast with the beige stays on the beige.
const ENOUGH_CONTRAST = 3;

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
 * The mark: the pixels that are opaque and, on a solid background, not that color. Returns
 * where each one sits ([x, y] as shares of the image, at its center) and their mean luminance.
 */
function markOf({ data, width, height }, background) {
  const points = [];
  let sum = 0;
  let count = 0;
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const i = (y * width + x) * 4;
      if (data[i + 3] < (background ? OPAQUE : CLEAR)) continue;
      if (background && distance(data, i, background) <= MATCH) continue;
      points.push([(x + 0.5) / width, (y + 0.5) / height]);
      if (data[i + 3] >= OPAQUE) {
        sum += luminance(data[i], data[i + 1], data[i + 2]);
        count += 1;
      }
    }
  }
  return { points, luminance: count ? sum / count : null };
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

/** The tile for a mark on transparency: beige unless the mark is too light to read on it. */
function tileFor(markLuminance) {
  if (markLuminance === null) return BEIGE;
  const onBeige = contrast(markLuminance, BEIGE_LUMINANCE);
  return onBeige >= ENOUGH_CONTRAST || onBeige >= contrast(markLuminance, DARK_LUMINANCE)
    ? BEIGE
    : DARK;
}

/**
 * How an image of width x height fills a box of the given shape (width / height).
 * pixels is the image drawn on a small canvas (ImageData, or { data, width, height }), or null
 * when it can't be read. Returns { mode, background }: mode is "cover" (fill the box) or
 * "contain" (show it whole, padded), and background the tile's color, or null for none.
 */
export function imageFit({ width, height, box = 3 / 2, pixels = null }) {
  if (!(width > 0 && height > 0 && box > 0)) return COVER;
  const ratio = width / height / box;
  const near = ratio <= NEAR_SHAPE && ratio >= 1 / NEAR_SHAPE;
  if (!readable(pixels)) return near ? COVER : { mode: "contain", background: BEIGE };

  const edge = edgeIndexes(pixels);
  const clear = edge.filter((i) => pixels.data[i + 3] < CLEAR).length / edge.length;
  const color = clear >= CLEAR_EDGES ? null : edgeColor(pixels, edge);
  if (clear < CLEAR_EDGES && !color) return COVER;

  const mark = markOf(pixels, color);
  const fills = cutClose(mark, pixels) ? false : near || coverKeeps(mark, ratio);
  return {
    mode: fills ? "cover" : "contain",
    background: color ? toHex(color) : tileFor(mark.luminance),
  };
}
