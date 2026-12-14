import { useEffect, useRef } from "react";
import { useNavigate } from "react-router-dom";
// Finn Clancy, VP Recruitment in Fall 2026, from the headshot on the Brothers page. Both
// drawings share one grid, so any character of one can turn into its twin in the other.
import smile from "./finn-smile.txt?raw";
import angry from "./finn-angry.txt?raw";

const COLS = 119;
const ROWS = 136;
const CALM = "#b4655e";
const RED = "#a91c1c";
const NOISE = "ent*#@=~";
const MARGIN = 4; // room around the drawing for characters that move, in cells
const REACH = 24; // how far around the pointer the ripple goes, in cells
const CALM_DOWN_AFTER = 2600; // ms he stays angry after a tap
const TAPS_TO_PORTAL = 4; // quick taps or clicks in a row that open the member portal
const TAP_GAP = 700; // ms allowed between two of them

const at = (lines, x, y) => lines[y]?.[x] ?? " ";
const smileLines = smile.split("\n");
const angryLines = angry.split("\n");
const CELLS = [];
for (let y = 0; y < ROWS; y++) {
  for (let x = 0; x < COLS; x++) {
    const a = at(smileLines, x, y);
    const b = at(angryLines, x, y);
    if (a !== " " || b !== " ") CELLS.push({ x, y, a, b, jitter: Math.random() });
  }
}

// Every character drawn once per color; frames then copy these instead of drawing text.
function makeGlyphs(cell) {
  const size = Math.ceil(cell * 2);
  const glyphs = new Map();
  for (const color of [CALM, RED]) {
    for (const char of new Set([...smile, ...angry, ...NOISE])) {
      if (char === " " || char === "\n") continue;
      const tile = document.createElement("canvas");
      tile.width = size;
      tile.height = size;
      const ctx = tile.getContext("2d");
      // DM Mono is 0.6em wide, so this makes a character exactly one cell wide.
      ctx.font = `500 ${cell / 0.6}px "DM Mono", monospace`;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillStyle = color;
      ctx.fillText(char, size / 2, size / 2);
      glyphs.set(color + char, tile);
    }
  }
  return { size, glyphs };
}

// Finn smiles until the pointer touches him: the characters around it ripple, and from
// there his face turns angry. He calms down when it leaves.
export default function Portrait() {
  const canvasRef = useRef(null);
  const navigate = useNavigate();

  // Four quick taps on him open the member portal. There is no hint: brothers know.
  useEffect(() => {
    const canvas = canvasRef.current;
    let taps = 0;
    let last = -Infinity;
    const onClick = () => {
      const now = Date.now();
      taps = now - last <= TAP_GAP ? taps + 1 : 1;
      last = now;
      if (taps < TAPS_TO_PORTAL) return;
      taps = 0;
      navigate("/portal");
    };
    canvas.addEventListener("click", onClick);
    return () => canvas.removeEventListener("click", onClick);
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
    let calmDown = 0;
    let anger = 0; // 0 smiling, 1 angry
    let push = 0; // how strongly the pointer moves characters, 0 to 1
    let origin = { x: COLS / 2, y: ROWS / 3 };
    const pointer = { x: origin.x, y: origin.y, toX: origin.x, toY: origin.y };

    const draw = (now) => {
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      const tremble = still ? 0 : anger * 0.18;
      const shakeX = Math.sin(now / 23) * tremble;
      const shakeY = Math.cos(now / 31) * tremble * 0.6;
      const turning = anger > 0 && anger < 1 && !still;
      for (const { x, y, a, b, jitter } of CELLS) {
        // The change spreads from where the pointer came in.
        const turn = (Math.hypot(x - origin.x, y - origin.y) / 150) * 0.8 + jitter * 0.15;
        const isAngry = anger > turn;
        let char = isAngry ? b : a;
        if (turning && Math.abs(anger - turn) < 0.05) {
          char = NOISE[Math.floor(Math.random() * NOISE.length)];
        }
        if (char === " ") continue;

        let dx = shakeX;
        let dy = shakeY;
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
          sprite.glyphs.get((isAngry ? RED : CALM) + char),
          (x + 0.5 + MARGIN / 2 + dx) * cell - sprite.size / 2,
          (y + 0.5 + MARGIN / 2 + dy) * cell - sprite.size / 2,
        );
      }
    };

    const tick = (now) => {
      const elapsed = Math.min(now - last, 50) / 1000;
      last = now;
      const goal = hovering ? 1 : 0;
      anger = still ? goal : Math.max(0, Math.min(1, anger + (hovering ? 1.5 : -1.1) * elapsed));
      push = still ? 0 : push + (goal - push) * Math.min(1, elapsed * 9);
      pointer.x += (pointer.toX - pointer.x) * Math.min(1, elapsed * 14);
      pointer.y += (pointer.toY - pointer.y) * Math.min(1, elapsed * 14);
      draw(now);
      // At rest there is nothing to animate.
      const busy = !still && (hovering || anger > 0 || push > 0.01);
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
      if (anger === 0) origin = { x: pointer.x, y: pointer.y };
      hovering = true;
      wake();
    };
    const leave = () => {
      hovering = false;
      wake();
    };
    // Fingers don't hover: a tap sets him off, and he calms down by himself.
    const onEnter = (e) => {
      enter(e);
      clearTimeout(calmDown);
      if (e.pointerType !== "mouse") calmDown = setTimeout(leave, CALM_DOWN_AFTER);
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
      clearTimeout(calmDown);
      observer.disconnect();
      canvas.removeEventListener("pointerenter", onEnter);
      canvas.removeEventListener("pointermove", follow);
      canvas.removeEventListener("pointerleave", onLeave);
    };
  }, []);

  // Quick taps would zoom the page on phones instead of counting.
  return <canvas ref={canvasRef} style={{ touchAction: "manipulation" }} />;
}
