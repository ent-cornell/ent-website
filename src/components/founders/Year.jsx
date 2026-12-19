import { useEffect, useRef } from "react";
import { yearMoments } from "./foundersData";

const SPEED = 80; // pixels per second
const RESUME_AFTER = 2500; // ms of calm after the visitor moves the strip themselves

const prefersReducedMotion = () =>
  typeof window !== "undefined" &&
  Boolean(window.matchMedia?.("(prefers-reduced-motion: reduce)").matches);

// Slides a native horizontal scroller by itself while it is on screen, in an endless loop.
// The visitor can always take over (swipe, trackpad, keys, or dragging with the mouse); the
// strip waits for them to finish and then carries on. A mouse resting on it holds it still, so
// a caption can be read. The page's own scroll is never held.
// Visitors who prefer reduced motion get a strip that only moves by hand.
function useAutoSlide(ref) {
  useEffect(() => {
    const el = ref.current;
    // Without IntersectionObserver (old browsers, tests) the strip is only moved by hand.
    if (!el || typeof IntersectionObserver === "undefined") return undefined;
    let frame = 0;
    let last = 0;
    // Our own position: browsers may round scrollLeft, which would swallow small steps.
    let position = 0;
    let holdUntil = 0;
    let pressed = false;
    let hovered = false;
    let drag = null;

    const tick = (now) => {
      frame = requestAnimationFrame(tick);
      const elapsed = Math.min(now - last, 50);
      last = now;
      // Moved by something other than us: the visitor has it.
      if (Math.abs(el.scrollLeft - position) > 2) holdUntil = now + RESUME_AFTER;
      if (pressed || hovered || now < holdUntil) {
        position = el.scrollLeft;
        return;
      }
      position += (SPEED * elapsed) / 1000;
      // The strip is rendered twice, so jumping back one copy is invisible.
      const copyWidth = el.firstElementChild.offsetWidth;
      if (position >= copyWidth) position -= copyWidth;
      el.scrollLeft = position;
    };
    const stop = () => {
      cancelAnimationFrame(frame);
      frame = 0;
    };
    const observer = new IntersectionObserver(
      ([entry]) => {
        stop();
        if (!entry.isIntersecting || prefersReducedMotion()) return;
        last = performance.now();
        position = el.scrollLeft;
        frame = requestAnimationFrame(tick);
      },
      { threshold: 0.35 },
    );
    observer.observe(el);

    // Touch already scrolls natively; only the mouse needs dragging.
    const onDown = (e) => {
      pressed = true;
      if (e.pointerType === "mouse" && e.button === 0) {
        drag = { x: e.clientX, from: el.scrollLeft };
      }
    };
    const onMove = (e) => {
      if (drag) el.scrollLeft = drag.from + drag.x - e.clientX;
    };
    const onUp = () => {
      if (!pressed) return;
      pressed = false;
      drag = null;
      holdUntil = performance.now() + RESUME_AFTER;
    };
    // A finger's touch ends at once, so only the mouse holds the strip by resting on it.
    const onEnter = (e) => {
      if (e.pointerType === "mouse") hovered = true;
    };
    const onLeave = () => {
      hovered = false;
    };
    el.addEventListener("pointerdown", onDown);
    el.addEventListener("pointerenter", onEnter);
    el.addEventListener("pointerleave", onLeave);
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onUp);
    return () => {
      stop();
      observer.disconnect();
      el.removeEventListener("pointerdown", onDown);
      el.removeEventListener("pointerenter", onEnter);
      el.removeEventListener("pointerleave", onLeave);
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onUp);
    };
  }, [ref]);
}

// "A year at ENT": a strip of the chapter's year that slides by itself.
export default function Year() {
  const ref = useRef(null);
  useAutoSlide(ref);
  return (
    <section id="about" className="fh-year" aria-labelledby="fh-year-title">
      <header className="fh-year-head">
        <h2 id="fh-year-title" className="fh-section-title">
          A year at ENT
        </h2>
      </header>
      <div ref={ref} className="fh-year-strip">
        {[0, 1].map((copy) => (
          <ol key={copy} className="fh-year-track" aria-hidden={copy === 1 || undefined}>
            {yearMoments.map((m) => (
              <li key={m.title} className="fh-year-moment">
                <figure>
                  <img
                    src={m.image}
                    alt={copy === 0 ? m.alt : ""}
                    loading="lazy"
                    draggable="false"
                    width="1800"
                    height="1200"
                  />
                </figure>
                <h3>{m.title}</h3>
                <p>{m.line}</p>
              </li>
            ))}
          </ol>
        ))}
      </div>
    </section>
  );
}
