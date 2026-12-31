import React, { useEffect, useLayoutEffect, useRef, useState } from "react";
import ReactDOM from "react-dom";
import "./StudentVentures.css";
import { studentventures } from "./StudentVenturesData";
import {
  ActiveFilters,
  FilterPopover,
  VentureFilterFields,
  VentureSearch,
} from "../shared/VentureFilters";
import { useVentureFilters } from "../shared/useVentureFilters";
import {
  canClearFilters,
  clearedFilters,
  filterCount,
  programName,
  programOptions,
} from "../shared/ventureSearch";
import { VENTURE_SECTORS, VENTURE_STATUSES } from "../shared/contract";
import { loadVentures } from "./studentVenturesFeed";
import { PUBLIC_SORTS, findStudentVentures } from "./studentVenturesFilters";
import { safeLink } from "./ventureLinks";
import VentureImage from "../shared/VentureImage";
import Words from "./Words";

// "ENT Pitch Competition, Fall 2025 (Mu)" without the pledge class, which visitors don't know.
const shortProgram = (program) => programName(program).replace(/\s*\([^)]*\)$/, "");

function VentureCard({ venture, onOpen, cardRef }) {
  const ventureUrl = safeLink(venture.link);
  return (
    <article className="venture-card" ref={cardRef}>
      <button
        type="button"
        className="venture-card-hit"
        aria-label={`Read more about ${venture.title}`}
        onClick={() => onOpen(venture)}
      />
      <div className="venture-img-wrap">
        <VentureImage
          src={venture.img}
          alt={venture.title}
          className="venture-img"
          loading="lazy"
          fallback={
            <span className="venture-img venture-img-name">
              <span>{venture.title}</span>
            </span>
          }
        />
      </div>
      <h2 className="venture-caption">{venture.title}</h2>
      <p className="venture-line">{venture.tagline || venture.desc}</p>
      {venture.founder && <p className="venture-founder">Founded by {venture.founder}</p>}
      {venture.programs && (
        <p className="venture-programs">{venture.programs.map(shortProgram).join(", ")}</p>
      )}
      {ventureUrl && (
        <a className="ent-link" href={ventureUrl} target="_blank" rel="noopener noreferrer">
          Learn more
        </a>
      )}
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
  // gone, back to the card that opened it. Back sits at the bottom: on a short screen the
  // modal scrolls, and it opens at its top, with the photo and the name in view.
  useLayoutEffect(() => {
    const el = modalRef.current;
    const opener = document.activeElement;
    if (el && !el.open) el.showModal();
    backRef.current?.focus({ preventScroll: true });
    if (el) el.scrollTop = 0;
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
        <VentureImage src={venture.img} alt={venture.title} className="venture-modal-img" />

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
              className="ent-button"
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
  const [filters, change] = useVentureFilters(PUBLIC_SORTS);
  const filtersButton = useRef(null);
  const [expanded, setExpanded] = useState(null); // { venture, originRect }
  const cardRefs = useRef({});

  useEffect(() => {
    let live = true;
    loadVentures(studentventures).then((shown) => live && shown && setVentures(shown));
    return () => {
      live = false;
    };
  }, []);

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
    <div className="ent-page ventures-page">
      <header className="ventures-intro">
        <h1>
          <Words>Student ventures, started by our members</Words>
        </h1>
        <p>
          Running apparel, AI tools, cakes, a jazz club. What they share is a member of ENT behind
          them.
        </p>
      </header>

      <main className="student-ventures">
        {/* ===== SEARCH AND FILTERS ===== */}
        <div className="ventures-toolbar">
          <VentureSearch
            className="ventures-search"
            aria-label="Search ventures"
            placeholder="Search ventures"
            value={filters.q}
            onSearch={(q) => change({ q })}
          />
          <FilterPopover
            className="ventures-filters"
            count={filterCount(filters)}
            showLabel={showLabel}
            canClear={canClearFilters(filters, PUBLIC_SORTS)}
            buttonRef={filtersButton}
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
          <ActiveFilters
            filters={filters}
            change={change}
            sorts={PUBLIC_SORTS}
            buttonRef={filtersButton}
          />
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
