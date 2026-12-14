import React, { useEffect, useLayoutEffect, useRef, useState } from "react";
import ReactDOM from "react-dom";
import { useSearchParams } from "react-router-dom";
import "./StudentVentures.css";
import { studentventures } from "./StudentVenturesData";
import { ActiveFilters, FilterPopover, VentureFilterFields } from "./VentureFilters";
import {
  canClearFilters,
  clearedFilters,
  filterCount,
  filterParams,
  programName,
  programOptions,
  readFilters,
} from "./portal/ventureFilters";
import { VENTURE_SECTORS, VENTURE_STATUSES } from "./portal/ventureOptions";
import { loadVentures } from "./studentVenturesFeed";
import { PUBLIC_SORTS, findStudentVentures } from "./studentVenturesFilters";
import { safeLink } from "./ventureLinks";

function VentureCard({ venture, onOpen, cardRef }) {
  const imageRef = useRef(null);
  const [hoverColor, setHoverColor] = useState("#111111");
  const [buttonForeground, setButtonForeground] = useState("#111111");
  const ventureUrl = safeLink(venture.link);

  useEffect(() => {
    const image = imageRef.current;
    if (!image) return;

    const sampleAverage = () => {
      try {
        const canvas = document.createElement("canvas");
        canvas.width = 32;
        canvas.height = 32;
        const context = canvas.getContext("2d", { willReadFrequently: true });
        if (!context) return;
        context.drawImage(image, 0, 0, 32, 32);
        const pixels = context.getImageData(0, 0, 32, 32).data;
        let darkest = [255, 255, 255];
        let brightest = [0, 0, 0];
        let darkLuminance = 255 * 1000;
        let brightLuminance = 0;
        let averageRed = 0;
        let averageGreen = 0;
        let averageBlue = 0;
        let sampleCount = 0;
        let vividCandidate = null;
        let vividScore = -1;

        const srgbToLinear = (channel) => {
          const value = channel / 255;
          return value <= 0.04045 ? value / 12.92 : Math.pow((value + 0.055) / 1.055, 2.4);
        };
        const relativeLuminance = (rgb) =>
          0.2126 * srgbToLinear(rgb[0]) +
          0.7152 * srgbToLinear(rgb[1]) +
          0.0722 * srgbToLinear(rgb[2]);

        for (let i = 0; i < pixels.length; i += 4) {
          if (pixels[i + 3] < 128) continue;
          const red = pixels[i];
          const green = pixels[i + 1];
          const blue = pixels[i + 2];
          const luminance = red * 299 + green * 587 + blue * 114;
          averageRed += red;
          averageGreen += green;
          averageBlue += blue;
          sampleCount += 1;
          if (luminance < darkLuminance) {
            darkLuminance = luminance;
            darkest = [red, green, blue];
          }
          if (luminance > brightLuminance) {
            brightLuminance = luminance;
            brightest = [red, green, blue];
          }

          const maxChannel = Math.max(red, green, blue);
          const minChannel = Math.min(red, green, blue);
          const saturation = maxChannel === 0 ? 0 : (maxChannel - minChannel) / maxChannel;
          if (saturation < 0.35) continue;
          const candidate = [red, green, blue];
          const candidateLuminance = relativeLuminance(candidate);
          if (candidateLuminance < 0.05 || candidateLuminance > 0.55) continue;
          const score = saturation * 2 - Math.abs(candidateLuminance - 0.22);
          if (score <= vividScore) continue;
          vividScore = score;
          vividCandidate = candidate;
        }

        if (sampleCount === 0) return;

        const average = [
          averageRed / sampleCount,
          averageGreen / sampleCount,
          averageBlue / sampleCount,
        ];
        const averageLuminance = relativeLuminance(average);
        let chosen = vividCandidate ?? (averageLuminance < 0.5 ? brightest : darkest);
        let chosenLuminance = relativeLuminance(chosen);

        while (chosenLuminance > 0.175) {
          chosen = [
            Math.round(chosen[0] * 0.75),
            Math.round(chosen[1] * 0.75),
            Math.round(chosen[2] * 0.75),
          ];
          chosenLuminance = relativeLuminance(chosen);
        }
        const chosenColor = `rgb(${chosen[0]}, ${chosen[1]}, ${chosen[2]})`;
        setHoverColor(chosenColor);
        setButtonForeground(chosenColor);
      } catch {
        setHoverColor("#111111");
        setButtonForeground("#111111");
      }
    };

    if (image.complete) sampleAverage();
    else image.addEventListener("load", sampleAverage, { once: true });

    return () => image.removeEventListener("load", sampleAverage);
  }, []);

  return (
    <article
      className="venture-card"
      ref={cardRef}
      style={{
        "--venture-average": hoverColor,
        "--venture-foreground": "#ffffff",
        "--venture-button-bg": "#ffffff",
        "--venture-button-color": buttonForeground,
      }}
    >
      <button
        type="button"
        className="venture-card-hit"
        aria-label={`Read more about ${venture.title}`}
        onClick={() => onOpen(venture)}
      />
      <div className="venture-img-wrap">
        {venture.img ? (
          <img
            ref={imageRef}
            src={venture.img}
            alt={venture.title}
            className="venture-img"
            loading="lazy"
          />
        ) : (
          <span className="venture-img venture-img-name">{venture.title}</span>
        )}
      </div>
      {/* The card's button already names the venture for screen readers. */}
      <div className="venture-caption" aria-hidden="true">
        {venture.title}
      </div>
      <div className="venture-hover">
        <h3>{venture.title}</h3>
        <p>{venture.tagline || venture.desc}</p>
        {venture.founder && (
          <p className="venture-hover-founder">
            Founded by <span>{venture.founder}</span>
          </p>
        )}
        {ventureUrl ? (
          <a
            href={ventureUrl}
            className="venture-card-info"
            target="_blank"
            rel="noopener noreferrer"
          >
            Learn more
          </a>
        ) : (
          <button type="button" className="venture-card-info" onClick={() => onOpen(venture)}>
            Learn more
          </button>
        )}
      </div>
    </article>
  );
}

/* ============================================================= */
/* EXPANDED VENTURE MODAL                                        */
/* Pops out from the exact spot the card was clicked, grows to   */
/* the center of the screen (FLIP-style transform animation),    */
/* and shrinks back to that same spot when closed.                */
/* ============================================================= */

function VentureModal({ venture, originRect, onClose }) {
  const modalRef = useRef(null);
  const backRef = useRef(null);
  const [phase, setPhase] = useState("opening"); // "opening" -> "open" -> "closing"
  const closingRef = useRef(false);

  // A modal dialog: the page behind it is inert, focus moves to Back and, once the modal is
  // gone, back to the card that opened it.
  useLayoutEffect(() => {
    const el = modalRef.current;
    const opener = document.activeElement;
    if (el && !el.open) el.showModal();
    backRef.current?.focus();
    return () => {
      // Closed before it leaves the page, so the card behind it can take focus again.
      if (el?.open) el.close?.();
      if (opener instanceof HTMLElement) opener.focus();
    };
  }, []);

  // Lock page scroll while the modal is open
  useEffect(() => {
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = prevOverflow;
    };
  }, []);

  // FLIP animation: start the modal exactly over the clicked card,
  // then let it grow/move into its centered position.
  useLayoutEffect(() => {
    const el = modalRef.current;
    if (!el || !originRect) return;

    const finalRect = el.getBoundingClientRect();

    // Guard against a 0x0 measurement (e.g. modal not laid out yet) -
    // dividing by zero would produce NaN/Infinity transforms and the
    // animation would silently fail to appear.
    if (
      finalRect.width === 0 ||
      finalRect.height === 0 ||
      originRect.width === 0 ||
      originRect.height === 0
    ) {
      setPhase("open");
      return;
    }

    const deltaX = originRect.left + originRect.width / 2 - (finalRect.left + finalRect.width / 2);
    const deltaY = originRect.top + originRect.height / 2 - (finalRect.top + finalRect.height / 2);
    const scaleX = originRect.width / finalRect.width;
    const scaleY = originRect.height / finalRect.height;

    el.style.transition = "none";
    el.style.transform = `translate(-50%, -50%) translate(${deltaX}px, ${deltaY}px) scale(${scaleX}, ${scaleY})`;

    // Force a reflow so the browser registers the starting position
    // before we animate away from it.
    // eslint-disable-next-line no-unused-expressions
    el.offsetHeight;

    requestAnimationFrame(() => {
      el.style.transition = "transform 0.45s cubic-bezier(0.22, 1, 0.36, 1)";
      el.style.transform = "translate(-50%, -50%)";
    });

    const t = setTimeout(() => setPhase("open"), 460);
    return () => clearTimeout(t);
  }, [originRect]);

  const handleClose = () => {
    if (closingRef.current) return;
    closingRef.current = true;
    setPhase("closing");

    const el = modalRef.current;
    if (el && originRect && originRect.width > 0 && originRect.height > 0) {
      const finalRect = el.getBoundingClientRect();
      const deltaX =
        originRect.left + originRect.width / 2 - (finalRect.left + finalRect.width / 2);
      const deltaY =
        originRect.top + originRect.height / 2 - (finalRect.top + finalRect.height / 2);
      const scaleX = originRect.width / finalRect.width;
      const scaleY = originRect.height / finalRect.height;

      el.style.transition = "transform 0.4s cubic-bezier(0.4, 0, 0.2, 1)";
      el.style.transform = `translate(-50%, -50%) translate(${deltaX}px, ${deltaY}px) scale(${scaleX}, ${scaleY})`;
    }

    setTimeout(onClose, 400);
  };

  useEffect(() => {
    const el = modalRef.current;
    const onKey = (e) => {
      if (e.key === "Escape") handleClose();
    };
    // A click outside the modal lands on its ::backdrop, which belongs to the dialog itself.
    const onBackdrop = (e) => {
      if (e.target === el) handleClose();
    };
    window.addEventListener("keydown", onKey);
    el?.addEventListener("click", onBackdrop);
    return () => {
      window.removeEventListener("keydown", onKey);
      el?.removeEventListener("click", onBackdrop);
    };
    // Mount only: handleClose guards itself with closingRef, so the first instance is enough.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const modalMarkup = (
    <>
      {/* Clicking outside the modal closes it. Keyboard users have Escape and "Back". */}
      <button
        type="button"
        className={"venture-modal-backdrop" + (phase === "closing" ? " closing" : "")}
        aria-label="Close"
        tabIndex={-1}
        onClick={handleClose}
      />
      {/* Escape cancels the dialog: handleClose runs the closing animation instead. */}
      <dialog
        className="venture-modal"
        ref={modalRef}
        aria-label={venture.title}
        onCancel={(e) => {
          e.preventDefault();
          handleClose();
        }}
      >
        {venture.img && <img src={venture.img} alt={venture.title} className="venture-modal-img" />}

        <div className={"venture-modal-content" + (phase === "open" ? " visible" : "")}>
          <h2 className="venture-modal-title">{venture.title}</h2>
          <p className="venture-modal-desc">{venture.desc || venture.tagline}</p>

          {venture.founder && (
            <p className="venture-modal-founder">
              Founder: <span>{venture.founder}</span>
            </p>
          )}

          {safeLink(venture.link) && (
            <a
              href={safeLink(venture.link)}
              className="venture-btn"
              target="_blank"
              rel="noopener noreferrer"
            >
              Learn More
            </a>
          )}

          <button type="button" ref={backRef} className="venture-modal-back" onClick={handleClose}>
            Back
          </button>
        </div>
      </dialog>
    </>
  );

  // Render into document.body via a portal so a transformed / overflow-hidden
  // ancestor elsewhere on the page can never clip or mis-position the modal.
  return ReactDOM.createPortal(modalMarkup, document.body);
}

/* ============================================================= */
/* PAGE                                                           */
/* ============================================================= */

export default function StudentVentures() {
  // The static list at once, then the portal's public feed in its place if it lists any.
  const [ventures, setVentures] = useState(studentventures);
  const [params, setParams] = useSearchParams();
  const filters = readFilters(params, PUBLIC_SORTS);
  const [expanded, setExpanded] = useState(null); // { venture, originRect }
  const cardRefs = useRef({});

  useEffect(() => {
    let live = true;
    loadVentures(studentventures).then((shown) => live && shown && setVentures(shown));
    return () => {
      live = false;
    };
  }, []);

  const change = (next) =>
    setParams(filterParams({ ...filters, ...next }, PUBLIC_SORTS), { replace: true });

  // The popup offers what the ventures carry, and any choice already in the address.
  const sectors = VENTURE_SECTORS.filter(
    (sector) =>
      filters.sectors.includes(sector) || ventures.some((v) => v.sectors?.includes(sector)),
  );
  const statuses = VENTURE_STATUSES.filter(
    ({ value }) => filters.status === value || ventures.some((v) => v.status === value),
  );
  const programs = programOptions(
    filters.program ? [...ventures, { programs: [programName(filters.program)] }] : ventures,
  );
  const showHiring = filters.hiring || ventures.some((v) => v.hiring);
  const filtered = findStudentVentures(ventures, filters);
  const showLabel = `Show ${filtered.length} ${filtered.length === 1 ? "venture" : "ventures"}`;

  const openVenture = (venture) => {
    const el = cardRefs.current[venture.title];
    if (!el) return;
    setExpanded({ venture, originRect: el.getBoundingClientRect() });
  };

  const closeVenture = () => setExpanded(null);

  return (
    <div className="ventures-page">
      {/* ===== HERO ===== */}
      <section className="ventures-hero">
        <img
          src="/images/AboutBackground.webp"
          alt="Student Ventures"
          className="ventures-hero-img"
        />
        <div className="ventures-hero-overlay">
          <h1>STUDENT VENTURES</h1>
        </div>
      </section>

      {/* ===== CONTENT ===== */}
      <main className="student-ventures">
        {/* ===== SEARCH AND FILTERS ===== */}
        <div className="ventures-toolbar">
          <input
            type="search"
            className="ventures-search"
            aria-label="Search ventures"
            placeholder="Search by name, idea or founder"
            value={filters.q}
            onChange={(e) => change({ q: e.target.value })}
          />
          <FilterPopover
            className="ventures-filters"
            count={filterCount(filters)}
            showLabel={showLabel}
            canClear={canClearFilters(filters, PUBLIC_SORTS)}
            onClear={() => change(clearedFilters(PUBLIC_SORTS))}
          >
            <VentureFilterFields
              filters={filters}
              change={change}
              sectors={sectors}
              statuses={statuses}
              programs={programs}
              showHiring={showHiring}
              sorts={PUBLIC_SORTS}
            />
          </FilterPopover>
        </div>
        <div className="ventures-status">
          <ActiveFilters filters={filters} change={change} sorts={PUBLIC_SORTS} />
          <output className="ventures-count">
            {filtered.length} {filtered.length === 1 ? "venture" : "ventures"}
          </output>
        </div>

        {/* ===== CARD GRID ===== */}
        <div className="student-ventures-grid">
          {filtered.map((v) => (
            <VentureCard
              key={v.title}
              venture={v}
              onOpen={openVenture}
              cardRef={(el) => (cardRefs.current[v.title] = el)}
            />
          ))}
        </div>

        {filtered.length === 0 && (
          <p className="ventures-empty">No venture matches these filters.</p>
        )}
      </main>

      {expanded && (
        <VentureModal
          venture={expanded.venture}
          originRect={expanded.originRect}
          onClose={closeVenture}
        />
      )}
    </div>
  );
}
