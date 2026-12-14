// The venture filters both ventures pages use: /studentVentures and the portal's Ventures page.
// A Filters button opens them in a popup (a panel under the button, a sheet from the bottom on
// phones), and the filters that are on show as small chips that remove themselves. Each page
// keeps the choices in its address (portal/ventureFilters.js) and passes them in.
import { useCallback, useEffect, useId, useRef, useState } from "react";
import { clearedFilters, programName, statusLabel } from "./portal/ventureFilters";
import "./VentureFilters.css";

function FilterPanel({ id, showLabel, canClear, onClear, onClose, buttonRef, children }) {
  const panelRef = useRef(null);
  const headingId = useId();

  // Closes and gives focus back to the Filters button.
  const closeToButton = useCallback(() => {
    onClose();
    buttonRef.current?.focus();
  }, [onClose, buttonRef]);

  useEffect(() => {
    const panel = panelRef.current;
    const button = buttonRef.current;
    // In place: the page doesn't jump to bring the panel into view.
    panel.focus({ preventScroll: true });
    const outside = (target) =>
      target instanceof Node && !panel.contains(target) && !button?.contains(target);
    // A click or tap outside, or Tab past the panel, closes it.
    const onPointer = (event) => outside(event.target) && onClose();
    const onFocus = (event) => outside(event.target) && onClose();
    const onKey = (event) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      closeToButton();
    };
    document.addEventListener("pointerdown", onPointer);
    document.addEventListener("focusin", onFocus);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onPointer);
      document.removeEventListener("focusin", onFocus);
      document.removeEventListener("keydown", onKey);
      // Focus that was inside the panel would be lost with it: the button takes it back.
      const current = document.activeElement;
      if (!current || current === document.body || !current.isConnected) button?.focus();
    };
  }, [onClose, closeToButton, buttonRef]);

  return (
    <>
      {/* Only shown on phones, behind the sheet. A tap on it is a tap outside. */}
      <div className="filter-popover-backdrop" aria-hidden="true" />
      {/* Not modal: open in place under the button, with no top layer or inert page. */}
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
          <button
            type="button"
            className="filter-popover-clear"
            disabled={!canClear}
            onClick={onClear}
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
 * results ("Show 3 ventures"); the filters apply as they change.
 */
export function FilterPopover({ count, showLabel, canClear, onClear, className = "", children }) {
  const [open, setOpen] = useState(false);
  const buttonRef = useRef(null);
  const id = useId();
  const close = useCallback(() => setOpen(false), []);

  return (
    <div className={`filter-popover ${className}`}>
      <button
        ref={buttonRef}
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
          buttonRef={buttonRef}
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
 * with no option is left out. `change` takes the fields that change.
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
            change({
              sectors: filters.sectors.includes(sector)
                ? filters.sectors.filter((s) => s !== sector)
                : [...filters.sectors, sector],
            })
          }
        />
      )}
      {statuses.length > 0 && (
        <ChoiceGroup
          legend="Status"
          options={statuses}
          isOn={(value) => filters.status === value}
          onToggle={(value) => change({ status: filters.status === value ? "" : value })}
        />
      )}
      {programs.length > 0 && (
        <ChoiceGroup
          legend="Program"
          options={asOptions(programs)}
          isOn={(name) => program === name}
          onToggle={(name) => change({ program: program === name ? "" : name })}
        />
      )}
      {showHiring && (
        <ChoiceGroup
          legend="Hiring"
          options={[{ value: "hiring", label: "Hiring now" }]}
          isOn={() => filters.hiring}
          onToggle={() => change({ hiring: !filters.hiring })}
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
export function ActiveFilters({ filters, change, sorts }) {
  const chips = [
    ...filters.sectors.map((sector) => ({
      key: `sector-${sector}`,
      label: sector,
      remove: { sectors: filters.sectors.filter((s) => s !== sector) },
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
  if (!chips.length) return null;

  return (
    <ul className="filter-tags" aria-label="Filters on">
      {chips.map(({ key, label, remove }) => (
        <li key={key}>
          <button
            type="button"
            className="filter-tag"
            aria-label={`Remove ${label}`}
            onClick={() => change(remove)}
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
            onClick={() => change(clearedFilters(sorts))}
          >
            Clear all
          </button>
        </li>
      )}
    </ul>
  );
}
