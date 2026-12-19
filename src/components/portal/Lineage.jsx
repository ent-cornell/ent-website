import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { api, photoUrl } from "./api";
import CountMark from "./CountMark";
import { ALL, familyChoices, findOnMap, initials, layOutLineage, lineToTop } from "./lineageLayout";
import PageTitle from "./PageTitle";
import { usePortal } from "./PortalContext";
import "./Lineage.css";

const RADIUS = 22;
const MIN_ZOOM = 0.3;
const MAX_ZOOM = 2;
const STEP = 1.25;
// A press that moves less than this, in pixels, is a click and not a drag.
const CLICK_DISTANCE = 5;

const clampZoom = (zoom) => Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, Math.round(zoom * 100) / 100));
const prefersStill = () => window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;
const short = (text) => (text.length > 13 ? `${text.slice(0, 12)}…` : text);

// The bootstrap already carries the map; GET /lineage is only asked when it doesn't.
function useLineage() {
  const { data } = usePortal();
  const given = data?.lineage ?? null;
  const [loaded, setLoaded] = useState({ body: null, error: null });
  const load = useCallback(
    () =>
      api.get("lineage").then(
        (body) => setLoaded({ body, error: null }),
        (error) => setLoaded({ body: null, error }),
      ),
    [],
  );
  useEffect(() => {
    if (!given) load();
  }, [given, load]);
  const retry = () => {
    setLoaded({ body: null, error: null });
    load();
  };
  return { lineage: given ?? loaded.body, error: loaded.error, retry };
}

/* The drawing itself. Memoized, so zooming only resizes the picture and draws nothing again. */
const Drawing = memo(function Drawing({ layout, lit, onPick }) {
  const at = new Map(layout.people.map((spot) => [spot.id, spot]));
  return (
    <>
      <clipPath id="portal-lineage-face">
        <circle r={RADIUS} />
      </clipPath>
      {layout.labels.map(({ text, x, y }) => (
        <text key={`${text}-${x}`} className="portal-lineage-label" x={x} y={y}>
          {text}
        </text>
      ))}
      {layout.links.map(({ from, to }) => {
        const big = at.get(from);
        const little = at.get(to);
        const turn = little.y - RADIUS - 14;
        const isLit = Boolean(lit?.has(from) && lit.has(to));
        return (
          <path
            key={to}
            className={isLit ? "is-lit" : lit ? "is-faded" : undefined}
            d={`M${big.x} ${big.y + RADIUS + 36}V${turn}H${little.x}V${little.y - RADIUS}`}
          />
        );
      })}
      {layout.people.map(({ id, x, y, node, starts }) => {
        const src = photoUrl(node.photo);
        const [first = "", ...rest] = String(node.name ?? "").split(" ");
        return (
          <g
            key={id}
            data-id={id}
            className={`portal-lineage-person${lit?.has(id) ? " is-lit" : lit ? " is-faded" : ""}`}
            transform={`translate(${x} ${y})`}
            onClick={() => onPick(id)}
          >
            <title>{[node.name, node.pledgeClass].filter(Boolean).join(", ")}</title>
            <circle r={RADIUS} />
            {src ? (
              <image
                href={src}
                x={-RADIUS}
                y={-RADIUS}
                width={RADIUS * 2}
                height={RADIUS * 2}
                preserveAspectRatio="xMidYMid slice"
                clipPath="url(#portal-lineage-face)"
              />
            ) : (
              <text className="portal-lineage-initials" dy="0.35em">
                {initials(node.name)}
              </text>
            )}
            <circle className="portal-lineage-ring" r={RADIUS} />
            <text className="portal-lineage-name" y={RADIUS + 16}>
              <tspan x="0">{short(first)}</tspan>
              {rest.length > 0 && (
                <tspan x="0" dy="1.2em">
                  {short(rest.join(" "))}
                </tspan>
              )}
            </text>
            {starts && (
              <text className="portal-lineage-starts" y={-RADIUS - 8}>
                {short(node.family)}
              </text>
            )}
          </g>
        );
      })}
    </>
  );
});

/* The same tree as nested lists, for keyboards and screen readers. */
function Branch({ id, littlesOf, byId, onPick }) {
  const littles = littlesOf.get(id) ?? [];
  return (
    <li>
      <button type="button" className="portal-link" onClick={() => onPick(id)}>
        {byId.get(id).node.name}
      </button>
      {littles.length > 0 && (
        <ul>
          {littles.map((little) => (
            <Branch key={little} id={little} littlesOf={littlesOf} byId={byId} onPick={onPick} />
          ))}
        </ul>
      )}
    </li>
  );
}

function LineList({ layout, onPick }) {
  const byId = new Map(layout.people.map((spot) => [spot.id, spot]));
  const littlesOf = new Map();
  for (const { id, bigId } of layout.people) {
    if (bigId) littlesOf.set(bigId, [...(littlesOf.get(bigId) ?? []), id]);
  }
  const tops = layout.people.filter((spot) => !spot.bigId);
  return (
    <details className="portal-lineage-list">
      <summary>The lines as a list</summary>
      <ul>
        {tops.map(({ id }) => (
          <Branch key={id} id={id} littlesOf={littlesOf} byId={byId} onPick={onPick} />
        ))}
      </ul>
    </details>
  );
}

function LineageMap({ nodes, families }) {
  const { openPerson } = usePortal();
  const [filter, setFilter] = useState(ALL);
  const [query, setQuery] = useState("");
  const [selected, setSelected] = useState(null);
  const [zoom, setZoom] = useState(0.8);
  // The person to bring into view, as a new object each time so the same one can come twice.
  const [focus, setFocus] = useState(null);
  const boxRef = useRef(null);
  const zoomRef = useRef(zoom);
  const anchorRef = useRef(null);
  const focusedRef = useRef(null);
  const framedRef = useRef(null);
  const panRef = useRef(null);
  const draggedRef = useRef(false);

  const choices = useMemo(() => familyChoices(nodes, families), [nodes, families]);
  const layout = useMemo(() => layOutLineage(nodes, filter), [nodes, filter]);
  const spot = layout.people.find((p) => p.id === selected) ?? null;
  const line = useMemo(
    () => (spot ? lineToTop(spot.id, layout.people) : []),
    [spot, layout.people],
  );
  const lit = useMemo(() => (line.length ? new Set(line) : null), [line]);
  const matches = useMemo(() => findOnMap(nodes, query), [nodes, query]);

  const onPick = useCallback(
    (id) => {
      setSelected(id);
      openPerson(id);
    },
    [openPerson],
  );

  // Shows someone's line: in view, readable and centred.
  const choose = (id) => {
    if (!layout.people.some((p) => p.id === id)) setFilter(ALL);
    setSelected(id);
    setQuery("");
    setFocus({ id });
    if (zoomRef.current < 0.8) setZoom(1);
  };

  const zoomBy = (factor, point) => {
    const box = boxRef.current;
    const current = zoomRef.current;
    const next = clampZoom(current * factor);
    if (next === current) return;
    const px = point ? point.x : box.clientWidth / 2;
    const py = point ? point.y : box.clientHeight / 2;
    anchorRef.current = {
      px,
      py,
      x: (box.scrollLeft + px) / current,
      y: (box.scrollTop + py) / current,
    };
    setZoom(next);
  };
  const fit = () => {
    const box = boxRef.current;
    anchorRef.current = null;
    setZoom(
      clampZoom(Math.min(box.clientWidth / layout.width, box.clientHeight / layout.height) || 1),
    );
    box.scrollLeft = 0;
    box.scrollTop = 0;
  };

  // A zoom keeps the point it started from in the same place.
  useLayoutEffect(() => {
    zoomRef.current = zoom;
    const box = boxRef.current;
    const anchor = anchorRef.current;
    anchorRef.current = null;
    if (!box || !anchor) return;
    box.scrollLeft = anchor.x * zoom - anchor.px;
    box.scrollTop = anchor.y * zoom - anchor.py;
  }, [zoom]);

  // A new map, the first one or another family's, opens at its top with its first line in view.
  // A data reload keeps the view, and a chosen person (below) still wins.
  useLayoutEffect(() => {
    const first = layout.people[0];
    if (!first || framedRef.current === filter) return;
    framedRef.current = filter;
    const box = boxRef.current;
    box.scrollTop = 0;
    box.scrollLeft = Math.max(0, first.x * zoomRef.current - box.clientWidth / 2);
  }, [filter, layout]);

  useLayoutEffect(() => {
    const target = focus && layout.people.find((p) => p.id === focus.id);
    if (!target || focusedRef.current === focus) return;
    focusedRef.current = focus;
    const box = boxRef.current;
    const left = target.x * zoom - box.clientWidth / 2;
    const top = target.y * zoom - box.clientHeight / 2;
    if (typeof box.scrollTo === "function") {
      box.scrollTo({ left, top, behavior: prefersStill() ? "auto" : "smooth" });
    } else {
      box.scrollLeft = left;
      box.scrollTop = top;
    }
  }, [focus, layout, zoom]);

  // Ctrl or Cmd and the wheel (or a trackpad pinch) zooms; the wheel alone scrolls.
  useEffect(() => {
    const box = boxRef.current;
    const onWheel = (e) => {
      if (!e.ctrlKey && !e.metaKey) return;
      e.preventDefault();
      const rect = box.getBoundingClientRect();
      zoomBy(Math.exp(-e.deltaY / 300), { x: e.clientX - rect.left, y: e.clientY - rect.top });
    };
    box.addEventListener("wheel", onWheel, { passive: false });
    return () => box.removeEventListener("wheel", onWheel);
  });

  // A mouse drags the map around. Touch screens scroll it as they scroll anything else.
  const onPointerDown = (e) => {
    if (e.pointerType !== "mouse" || e.button !== 0) return;
    const box = boxRef.current;
    draggedRef.current = false;
    panRef.current = {
      id: e.pointerId,
      x: e.clientX,
      y: e.clientY,
      left: box.scrollLeft,
      top: box.scrollTop,
      moved: false,
    };
  };
  const onPointerMove = (e) => {
    const pan = panRef.current;
    if (!pan) return;
    const box = boxRef.current;
    const dx = e.clientX - pan.x;
    const dy = e.clientY - pan.y;
    if (!pan.moved && Math.hypot(dx, dy) < CLICK_DISTANCE) return;
    if (!pan.moved) {
      pan.moved = true;
      box.setPointerCapture?.(pan.id);
      box.classList.add("is-panning");
    }
    box.scrollLeft = pan.left - dx;
    box.scrollTop = pan.top - dy;
  };
  const onPointerUp = () => {
    draggedRef.current = Boolean(panRef.current?.moved);
    panRef.current = null;
    boxRef.current.classList.remove("is-panning");
  };
  const onClickCapture = (e) => {
    if (!draggedRef.current) return;
    draggedRef.current = false;
    e.stopPropagation();
  };

  const top = line.length ? layout.people.find((p) => p.id === line.at(-1)) : null;

  return (
    <>
      <form
        className="portal-search portal-lineage-search"
        onSubmit={(e) => {
          e.preventDefault();
          if (matches[0]) choose(matches[0].id);
        }}
      >
        <input
          type="search"
          aria-label="Find a name on the map"
          placeholder="Find a name"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
        <label className="portal-lineage-family">
          Family
          <select value={filter} onChange={(e) => setFilter(e.target.value)}>
            <option value={ALL}>All families</option>
            {choices.map(({ key, name, size }) => (
              <option key={key} value={key}>
                {name} ({size})
              </option>
            ))}
          </select>
        </label>
      </form>
      {query.trim() && (
        <ul className="portal-lineage-matches" aria-label="Names on the map">
          {matches.map((node) => (
            <li key={node.id}>
              <button type="button" className="portal-link" onClick={() => choose(node.id)}>
                {node.name}
              </button>
              <span>{[node.family, node.pledgeClass].filter(Boolean).join(", ")}</span>
            </li>
          ))}
          {matches.length === 0 && <li>Nobody by that name is on the map.</li>}
        </ul>
      )}

      <div className="portal-bar">
        <output>
          {spot
            ? line.length > 1
              ? `${spot.node.name}: ${line.length - 1} ${line.length === 2 ? "generation" : "generations"} below ${top.node.name}`
              : `${spot.node.name} is at the top of the line`
            : `${layout.people.length} ${layout.people.length === 1 ? "person" : "people"}`}
        </output>
        {spot && (
          <>
            <button type="button" className="portal-link" onClick={() => openPerson(spot.id)}>
              Open profile
            </button>
            <button type="button" className="portal-link" onClick={() => setSelected(null)}>
              Clear
            </button>
          </>
        )}
        <fieldset className="portal-lineage-zoom">
          <legend>Zoom</legend>
          <button
            type="button"
            aria-label="Zoom out"
            disabled={zoom <= MIN_ZOOM}
            onClick={() => zoomBy(1 / STEP)}
          >
            &minus;
          </button>
          <output aria-label="Zoom level">{Math.round(zoom * 100)}%</output>
          <button
            type="button"
            aria-label="Zoom in"
            disabled={zoom >= MAX_ZOOM}
            onClick={() => zoomBy(STEP)}
          >
            +
          </button>
          <button type="button" onClick={fit}>
            Fit
          </button>
        </fieldset>
      </div>

      <div
        ref={boxRef}
        className="portal-lineage-box"
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
        onClickCapture={onClickCapture}
      >
        <svg
          className="portal-lineage-map"
          viewBox={`0 0 ${layout.width} ${layout.height}`}
          width={layout.width * zoom}
          height={layout.height * zoom}
          aria-hidden="true"
        >
          <Drawing layout={layout} lit={lit} onPick={onPick} />
        </svg>
      </div>
      <p className="portal-hint">
        Choose a person to open their profile.
        <span className="portal-keyboard"> Drag to move around. Hold Ctrl and scroll to zoom.</span>
      </p>

      <LineList layout={layout} onPick={onPick} />
    </>
  );
}

export default function Lineage() {
  const { lineage, error, retry } = useLineage();
  const nodes = lineage?.nodes ?? [];
  const families = lineage?.families ?? [];

  return (
    <>
      <PageTitle
        aside={families.length > 0 && <CountMark number={families.length} label="families" />}
      >
        Lineage
      </PageTitle>
      <p className="portal-intro">
        Bigs, littles and families. Find a name to light up their line, or pick a family.
      </p>
      {!lineage && !error && <p className="portal-empty">Loading the map.</p>}
      {!lineage && error && (
        <p className="portal-empty">
          {error.message}{" "}
          <button type="button" className="portal-link" onClick={retry}>
            Try again
          </button>
        </p>
      )}
      {lineage && nodes.length === 0 && <p className="portal-empty">Nobody is on the map yet.</p>}
      {nodes.length > 0 && <LineageMap nodes={nodes} families={families} />}
    </>
  );
}
