// The venture filters both ventures pages use: /studentVentures and the portal's Ventures page.
// A Filters button opens them in a popup (a panel under the button, a sheet from the bottom on
// phones), and the filters that are on show as small chips that remove themselves. Each page
// keeps the choices in its address (portal/ventureFilters.js) with useVentureFilters.js.
import { useCallback, useEffect, useId, useRef, useState } from "react";
import { clearedFilters, programName, statusLabel } from "./portal/ventureFilters";
import "./VentureFilters.css";

// Phones get the sheet from the bottom (VentureFilters.css), modal, with the page held still
// behind it. The popup follows the query while it is open, as when a phone turns.
const PHONE = "(max-width: 600px)";
// The panel gets this much height when the window has it; with less room under the button, the
// page scrolls to show it.
const PANEL_HEIGHT = 420;
const EDGE = 16;

// The bottom of the site's sticky navbar, which covers the top of the window.
const navbarBottom = () =>
  Math.max(0, document.querySelector(".navbar")?.getBoundingClientRect().bottom ?? 0);

// Makes everything on the page but `keep` inert, and returns what undoes it.
function inertAround(keep) {
  const changed = [];
  for (let node = keep[0]; node?.parentElement && node !== document.body;) {
    const parent = node.parentElement;
    for (const sibling of parent.children) {
      if (sibling === node || keep.includes(sibling) || sibling.hasAttribute("inert")) continue;
      sibling.setAttribute("inert", "");
      changed.push(sibling);
    }
    node = parent;
  }
  return () => changed.forEach((element) => element.removeAttribute("inert"));
}

function FilterPanel({ id, showLabel, canClear, onClear, onClose, buttonRef, children }) {
  const panelRef = useRef(null);
  const backdropRef = useRef(null);
  const headingId = useId();

  // Closes and gives focus back to the Filters button.
  const closeToButton = useCallback(() => {
    onClose();
    buttonRef.current?.focus();
  }, [onClose, buttonRef]);

  useEffect(() => {
    const panel = panelRef.current;
    const button = buttonRef.current;
    const backdrop = backdropRef.current;
    const html = document.documentElement;
    const overflow = html.style.overflow;
    const media = window.matchMedia?.(PHONE);
    let release = null;
    // Under the button, the panel fits the room left in the window, so its buttons stay in view,
    // and gets at least PANEL_HEIGHT, or all there is under the navbar in a short window.
    const fit = () => {
      const room = window.innerHeight - panel.getBoundingClientRect().top - EDGE;
      const most = window.innerHeight - navbarBottom() - 2 * EDGE;
      panel.style.setProperty("--filter-fit", `${Math.max(room, Math.min(PANEL_HEIGHT, most))}px`);
    };
    // A sheet on phones: modal, with the page behind it still and inert. A panel otherwise, which
    // the page scrolls to show, clear of the navbar, when it has too little room.
    const layOut = (phone) => {
      release?.();
      release = null;
      html.style.overflow = phone ? "hidden" : overflow;
      if (phone) {
        panel.setAttribute("aria-modal", "true");
        release = inertAround([panel, backdrop]);
      } else {
        panel.removeAttribute("aria-modal");
      }
      fit();
      if (phone) return;
      panel.style.scrollMarginTop = `${navbarBottom() + EDGE}px`;
      panel.style.scrollMarginBottom = `${EDGE}px`;
      panel.scrollIntoView({ block: "nearest" });
    };
    layOut(Boolean(media?.matches));
    // In place: the page doesn't jump to bring the panel into view, unless it has too little
    // room under the button.
    panel.focus({ preventScroll: true });
    const onMedia = (event) => layOut(event.matches);
    const outside = (target) =>
      target instanceof Node && !panel.contains(target) && !button?.contains(target);
    // A click or tap outside, or Tab past the panel, closes it. The phone's backdrop closes it
    // on its own click: closing on pointerdown would remove it before the click, and the click
    // would land on the link or button under it.
    const onPointer = (event) => outside(event.target) && event.target !== backdrop && onClose();
    const onFocus = (event) => outside(event.target) && onClose();
    const onKey = (event) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      closeToButton();
    };
    media?.addEventListener?.("change", onMedia);
    document.addEventListener("pointerdown", onPointer);
    document.addEventListener("focusin", onFocus);
    document.addEventListener("keydown", onKey);
    window.addEventListener("resize", fit);
    window.addEventListener("scroll", fit, { passive: true });
    return () => {
      media?.removeEventListener?.("change", onMedia);
      document.removeEventListener("pointerdown", onPointer);
      document.removeEventListener("focusin", onFocus);
      document.removeEventListener("keydown", onKey);
      window.removeEventListener("resize", fit);
      window.removeEventListener("scroll", fit);
      release?.();
      html.style.overflow = overflow;
      // Focus that was inside the panel would be lost with it: the button takes it back.
      const current = document.activeElement;
      if (!current || current === document.body || !current.isConnected) button?.focus();
    };
  }, [onClose, closeToButton, buttonRef]);

  return (
    <>
      {/* Only shown on phones, behind the sheet. A tap on it closes the sheet and nothing else. */}
      <div
        ref={backdropRef}
        className="filter-popover-backdrop"
        aria-hidden="true"
        onClick={onClose}
      />
      {/* Opened in place, with no top layer: the effect above makes it modal on phones. */}
      <dialog
        ref={panelRef}
        open
        id={id}
        aria-labelledby={headingId}
        tabIndex={-1}
        className="filter-popover-panel"
      >
        <div className="filter-popover-head">
          <h2 id={headingId}>Filters</h2>
          <button
            type="button"
            className="filter-popover-close"
            aria-label="Close filters"
            onClick={closeToButton}
          >
            <span aria-hidden="true">×</span>
          </button>
        </div>
        <div className="filter-popover-body">{children}</div>
        <div className="filter-popover-foot">
          {/* aria-disabled, not disabled: a disabled button would drop the focus it has. */}
          <button
            type="button"
            className="filter-popover-clear"
            aria-disabled={!canClear}
            onClick={() => canClear && onClear()}
          >
            Clear all
          </button>
          <button type="button" className="filter-popover-show" onClick={closeToButton}>
            {showLabel}
          </button>
        </div>
      </dialog>
    </>
  );
}

/**
 * The Filters button, with how many filters are on, and its popup. `showLabel` names the
 * results ("Show 3 ventures"); the filters apply as they change. `buttonRef` holds the Filters
 * button, for ActiveFilters to give focus to when the last chip goes.
 */
export function FilterPopover({
  count,
  showLabel,
  canClear,
  onClear,
  buttonRef,
  className = "",
  children,
}) {
  const [open, setOpen] = useState(false);
  const ownRef = useRef(null);
  const toggleRef = buttonRef ?? ownRef;
  const id = useId();
  const close = useCallback(() => setOpen(false), []);

  return (
    <div className={`filter-popover ${className}`}>
      <button
        ref={toggleRef}
        type="button"
        className="filter-popover-toggle"
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-controls={open ? id : undefined}
        aria-label={count > 0 ? `Filters, ${count} on` : undefined}
        onClick={() => setOpen((isOpen) => !isOpen)}
      >
        Filters
        {count > 0 && <span className="filter-popover-count">{count}</span>}
      </button>
      {open && (
        <FilterPanel
          id={id}
          showLabel={showLabel}
          canClear={canClear}
          onClear={onClear}
          onClose={close}
          buttonRef={toggleRef}
        >
          {children}
        </FilterPanel>
      )}
    </div>
  );
}

function ChoiceGroup({ legend, options, isOn, onToggle }) {
  return (
    <fieldset className="filter-group">
      <legend>{legend}</legend>
      <ul className="filter-choices">
        {options.map(({ value, label }) => (
          <li key={value}>
            <button
              type="button"
              className="filter-choice"
              aria-pressed={isOn(value)}
              onClick={() => onToggle(value)}
            >
              {label}
            </button>
          </li>
        ))}
      </ul>
    </fieldset>
  );
}

const asOptions = (values) => values.map((value) => ({ value, label: value }));

/**
 * The popup's fields: sectors (several at once), status, program, hiring and sort. A group
 * with no option is left out. `change` takes the fields that change, or a function from the
 * filters to them: each toggle reads the filters as the last change left them.
 */
export function VentureFilterFields({
  filters,
  change,
  sectors,
  statuses,
  programs,
  showHiring,
  sorts,
}) {
  const program = programName(filters.program);
  return (
    <>
      {sectors.length > 0 && (
        <ChoiceGroup
          legend="Sectors"
          options={asOptions(sectors)}
          isOn={(sector) => filters.sectors.includes(sector)}
          onToggle={(sector) =>
            change((now) => ({
              sectors: now.sectors.includes(sector)
                ? now.sectors.filter((s) => s !== sector)
                : [...now.sectors, sector],
            }))
          }
        />
      )}
      {statuses.length > 0 && (
        <ChoiceGroup
          legend="Status"
          options={statuses}
          isOn={(value) => filters.status === value}
          onToggle={(value) => change((now) => ({ status: now.status === value ? "" : value }))}
        />
      )}
      {programs.length > 0 && (
        <ChoiceGroup
          legend="Program"
          options={asOptions(programs)}
          isOn={(name) => program === name}
          onToggle={(name) =>
            change((now) => ({ program: programName(now.program) === name ? "" : name }))
          }
        />
      )}
      {showHiring && (
        <ChoiceGroup
          legend="Hiring"
          options={[{ value: "hiring", label: "Hiring now" }]}
          isOn={() => filters.hiring}
          onToggle={() => change((now) => ({ hiring: !now.hiring }))}
        />
      )}
      <fieldset className="filter-group">
        <legend>Sort by</legend>
        <div className="filter-sorts">
          {sorts.map((option) => (
            <button
              key={option.id}
              type="button"
              aria-pressed={filters.sort === option.id}
              onClick={() => change({ sort: option.id })}
            >
              {option.label}
            </button>
          ))}
        </div>
      </fieldset>
    </>
  );
}

/** The filters that are on, and a sort other than the default, as chips that remove them. */
export function ActiveFilters({ filters, change, sorts, buttonRef }) {
  const listRef = useRef(null);
  // The chip just removed: once it is gone, focus goes to the chip that took its place, the one
  // before it, or the Filters button when none is left.
  const removed = useRef(null);
  const chips = [
    ...filters.sectors.map((sector) => ({
      key: `sector-${sector}`,
      label: sector,
      remove: (now) => ({ sectors: now.sectors.filter((s) => s !== sector) }),
    })),
    filters.status && {
      key: "status",
      label: statusLabel(filters.status) ?? filters.status,
      remove: { status: "" },
    },
    filters.program && {
      key: "program",
      label: programName(filters.program),
      remove: { program: "" },
    },
    filters.hiring && { key: "hiring", label: "Hiring now", remove: { hiring: false } },
    filters.sort !== sorts[0].id && {
      key: "sort",
      label: `Sort: ${sorts.find((option) => option.id === filters.sort)?.label}`,
      remove: { sort: sorts[0].id },
    },
  ].filter(Boolean);

  useEffect(() => {
    const gone = removed.current;
    if (!gone || chips.some(({ key }) => gone.keys.includes(key))) return;
    removed.current = null;
    const left = listRef.current?.querySelectorAll(".filter-tag") ?? [];
    (left[Math.min(gone.index, left.length - 1)] ?? buttonRef?.current)?.focus();
  });

  if (!chips.length) return null;

  const removeChip = (keys, index, fields) => {
    removed.current = { keys, index };
    change(fields);
  };

  return (
    <ul ref={listRef} className="filter-tags" aria-label="Filters on">
      {chips.map(({ key, label, remove }, index) => (
        <li key={key}>
          <button
            type="button"
            className="filter-tag"
            aria-label={`Remove ${label}`}
            onClick={() => removeChip([key], index, remove)}
          >
            {label}
            <span aria-hidden="true">×</span>
          </button>
        </li>
      ))}
      {chips.length > 1 && (
        <li>
          <button
            type="button"
            className="filter-tags-clear"
            onClick={() =>
              removeChip(
                chips.map(({ key }) => key),
                0,
                clearedFilters(sorts),
              )
            }
          >
            Clear all
          </button>
        </li>
      )}
    </ul>
  );
}

/**
 * The search box. It keeps what is typed in its own state and writes the address after: the
 * address changes in a transition, and a box that showed it would drop keys typed quickly.
 * `value` is the search in the address; when something else changes it, as Back does, the box
 * follows. Every other prop goes to the input.
 */
export function VentureSearch({ value, onSearch, ...input }) {
  const [text, setText] = useState(value);
  // The search last written, until the address shows it.
  const writing = useRef(null);

  useEffect(() => {
    if (value === writing.current) writing.current = null;
    else if (writing.current === null) setText(value);
  }, [value]);

  return (
    <input
      {...input}
      type="search"
      value={text}
      onChange={(e) => {
        const next = e.target.value;
        setText(next);
        // The address may already show it, with nothing left to wait for.
        writing.current = next === value ? null : next;
        onSearch(next);
      }}
    />
  );
}
