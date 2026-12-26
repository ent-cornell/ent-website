import { useEffect, useRef } from "react";
import { useNavigate } from "react-router-dom";
// Ezra Cornell, the university's founder, drawn from the engraving in "True and Firm",
// A. B. Cornell's 1884 biography (public domain).
import drawing from "./ezra-cornell.txt?raw";

const COLS = 123;
const ROWS = 142;
const INK = "#5b7386";
const MARGIN = 4; // room around the drawing for characters that move, in cells
const REACH = 24; // how far around the pointer the ripple goes, in cells
const SETTLE_AFTER = 2600; // ms the ripple lasts after a tap
const TAPS_TO_PORTAL = 4; // quick taps or clicks in a row that start the way into the portal
const TAP_GAP = 700; // ms allowed between two of them
// After the taps, one circle traced around his face opens the member portal.
const FACE = { x: 56, y: 34, radius: 30 }; // his head in the drawing, in cells
const RING = [0.5, 1.7]; // where the circle may run, in face radii from its center
const CIRCLE_TIME = 6000; // ms to trace it in
const OFF_RING_TIME = 500; // ms the pointer may stray from the ring
const FULL_TURN = 2 * Math.PI * 0.85; // one turn, with some slack

const at = (lines, x, y) => lines[y]?.[x] ?? " ";
const drawingLines = drawing.split("\n");
const CELLS = [];
for (let y = 0; y < ROWS; y++) {
  for (let x = 0; x < COLS; x++) {
    const char = at(drawingLines, x, y);
    if (char !== " ") CELLS.push({ x, y, char });
  }
}

// Every character drawn once; frames then copy these instead of drawing text.
function makeGlyphs(cell) {
  const size = Math.ceil(cell * 2);
  const glyphs = new Map();
  for (const char of new Set(drawing)) {
    if (char === " " || char === "\n") continue;
    const tile = document.createElement("canvas");
    tile.width = size;
    tile.height = size;
    const ctx = tile.getContext("2d");
    // DM Mono is 0.6em wide, so this makes a character exactly one cell wide.
    ctx.font = `500 ${cell / 0.6}px "DM Mono", monospace`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillStyle = INK;
    ctx.fillText(char, size / 2, size / 2);
    glyphs.set(char, tile);
  }
  return { size, glyphs };
}

// Where the pointer touches him the characters around it ripple, and they settle when it
// leaves.
export default function Portrait() {
  const canvasRef = useRef(null);
  const navigate = useNavigate();

  // Four quick taps on him, then one circle around his face with the mouse or a finger, open
  // the member portal. There is no hint: brothers know. (The plain
  // way in is the footer's link.)
  useEffect(() => {
    const canvas = canvasRef.current;
    let taps = 0;
    let last = -Infinity;
    // While armed: when the time runs out, how far the pointer has turned around his face, its
    // last angle on the ring, and since when it has been off the ring.
    let armed = null;
    let timer = 0;

    // Where a pointer is from the center of his face: distance in face radii, and angle.
    const fromFace = (e) => {
      const box = canvas.getBoundingClientRect();
      const x = ((e.clientX - box.left) / box.width) * (COLS + MARGIN) - MARGIN / 2 - FACE.x;
      const y = ((e.clientY - box.top) / box.height) * (ROWS + MARGIN) - MARGIN / 2 - FACE.y;
      return { distance: Math.hypot(x, y) / FACE.radius, angle: Math.atan2(y, x) };
    };
    const disarm = () => {
      armed = null;
      clearTimeout(timer);
      window.removeEventListener("pointermove", onMove);
      canvas.style.touchAction = "manipulation";
    };
    const onMove = (e) => {
      const now = Date.now();
      if (!armed || now > armed.until) {
        disarm();
        return;
      }
      const { distance, angle } = fromFace(e);
      if (distance < RING[0] || distance > RING[1]) {
        // Only once the circle has started: the taps leave the pointer on his face.
        if (armed.angle === null) return;
        armed.offSince ??= now;
        if (now - armed.offSince > OFF_RING_TIME) disarm();
        return;
      }
      armed.offSince = null;
      if (armed.angle !== null) {
        let step = angle - armed.angle;
        if (step > Math.PI) step -= 2 * Math.PI;
        if (step < -Math.PI) step += 2 * Math.PI;
        armed.turned += step;
      }
      armed.angle = angle;
      // Either way round.
      if (Math.abs(armed.turned) >= FULL_TURN) {
        disarm();
        navigate("/portal");
      }
    };
    const arm = () => {
      disarm();
      armed = { until: Date.now() + CIRCLE_TIME, turned: 0, angle: null, offSince: null };
      timer = setTimeout(disarm, CIRCLE_TIME);
      window.addEventListener("pointermove", onMove);
      // A finger drags the circle: the page must not scroll under it.
      canvas.style.touchAction = "none";
    };
    const onTouchMove = (e) => {
      if (armed) e.preventDefault();
    };
    const onClick = () => {
      const now = Date.now();
      taps = now - last <= TAP_GAP ? taps + 1 : 1;
      last = now;
      if (taps < TAPS_TO_PORTAL) return;
      taps = 0;
      arm();
    };
    canvas.addEventListener("click", onClick);
    canvas.addEventListener("touchmove", onTouchMove, { passive: false });
    return () => {
      disarm();
      canvas.removeEventListener("click", onClick);
      canvas.removeEventListener("touchmove", onTouchMove);
    };
  }, [navigate]);

  useEffect(() => {
    const canvas = canvasRef.current;
    const ctx = canvas.getContext("2d");
    if (!ctx) return undefined;
    const still = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;

    let cell = 0;
    let sprite = null;
    let frame = 0;
    let last = 0;
    let hovering = false;
    let settle = 0;
    let push = 0; // how strongly the pointer moves characters, 0 to 1
    const pointer = { x: COLS / 2, y: ROWS / 3, toX: COLS / 2, toY: ROWS / 3 };

    const draw = (now) => {
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      for (const { x, y, char } of CELLS) {
        let dx = 0;
        let dy = 0;
        if (push > 0.01) {
          const fromX = x - pointer.x;
          const fromY = y - pointer.y;
          const distance = Math.hypot(fromX, fromY);
          if (distance < REACH) {
            // Under one cell at its strongest, so the drawing sways but never opens up.
            const fade = (1 - distance / REACH) ** 2 * Math.min(1, distance / 8) * push;
            const wave = Math.sin(distance * 0.55 - now / 130) * 0.85 * fade;
            dx += (fromX / (distance || 1)) * wave;
            dy += (fromY / (distance || 1)) * wave;
          }
        }
        ctx.drawImage(
          sprite.glyphs.get(char),
          (x + 0.5 + MARGIN / 2 + dx) * cell - sprite.size / 2,
          (y + 0.5 + MARGIN / 2 + dy) * cell - sprite.size / 2,
        );
      }
    };

    const tick = (now) => {
      const elapsed = Math.min(now - last, 50) / 1000;
      last = now;
      const goal = hovering ? 1 : 0;
      push = still ? 0 : push + (goal - push) * Math.min(1, elapsed * 9);
      pointer.x += (pointer.toX - pointer.x) * Math.min(1, elapsed * 14);
      pointer.y += (pointer.toY - pointer.y) * Math.min(1, elapsed * 14);
      draw(now);
      // At rest there is nothing to animate.
      const busy = !still && (hovering || push > 0.01);
      frame = busy ? requestAnimationFrame(tick) : 0;
    };
    const wake = () => {
      if (frame || !sprite) return;
      last = performance.now();
      frame = requestAnimationFrame(tick);
    };

    const resize = () => {
      const box = canvas.parentElement.clientWidth;
      if (!box) return;
      const ratio = Math.min(window.devicePixelRatio || 1, 2);
      // The canvas is a little larger than the drawing, so moving characters aren't cut.
      const size = Math.min(box / COLS, (window.innerHeight * 0.84) / ROWS);
      cell = size * ratio;
      canvas.width = Math.round((COLS + MARGIN) * cell);
      canvas.height = Math.round((ROWS + MARGIN) * cell);
      canvas.style.width = `${(COLS + MARGIN) * size}px`;
      canvas.style.height = `${(ROWS + MARGIN) * size}px`;
      canvas.style.margin = `${(-MARGIN / 2) * size}px`;
      sprite = makeGlyphs(cell);
      draw(0);
    };

    const follow = (e) => {
      const box = canvas.getBoundingClientRect();
      pointer.toX = ((e.clientX - box.left) / box.width) * (COLS + MARGIN) - MARGIN / 2;
      pointer.toY = ((e.clientY - box.top) / box.height) * (ROWS + MARGIN) - MARGIN / 2;
    };
    const enter = (e) => {
      follow(e);
      pointer.x = pointer.toX;
      pointer.y = pointer.toY;
      hovering = true;
      wake();
    };
    const leave = () => {
      hovering = false;
      wake();
    };
    // Fingers don't hover: a tap starts the ripple, and it settles by itself.
    const onEnter = (e) => {
      enter(e);
      clearTimeout(settle);
      if (e.pointerType !== "mouse") settle = setTimeout(leave, SETTLE_AFTER);
    };
    const onLeave = (e) => {
      if (e.pointerType === "mouse") leave();
    };

    const observer = new ResizeObserver(resize);
    let gone = false;
    const font = document.fonts?.load('500 10px "DM Mono"') ?? Promise.resolve();
    // Without the web font the drawing still works, in the system's monospace.
    font
      .catch(() => {})
      .then(() => {
        if (!gone) observer.observe(canvas.parentElement);
      });
    canvas.addEventListener("pointerenter", onEnter);
    canvas.addEventListener("pointermove", follow);
    canvas.addEventListener("pointerleave", onLeave);
    return () => {
      gone = true;
      cancelAnimationFrame(frame);
      clearTimeout(settle);
      observer.disconnect();
      canvas.removeEventListener("pointerenter", onEnter);
      canvas.removeEventListener("pointermove", follow);
      canvas.removeEventListener("pointerleave", onLeave);
    };
  }, []);

  // Quick taps would zoom the page on phones instead of counting.
  return <canvas ref={canvasRef} style={{ touchAction: "manipulation" }} />;
}
