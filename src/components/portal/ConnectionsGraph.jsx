import { useEffect, useReducer, useRef, useState } from "react";
import { PERSON_RADIUS, layOut } from "./graphLayout";

// A press that moves less than this, in pixels, is a click and not a drag.
const CLICK_DISTANCE = 5;
// Half the emblem's size inside a circle, which leaves it about the avatars' margin.
const EMBLEM_HALF = PERSON_RADIUS * 0.64;

/*
  The graph of who shares what. Give it a `key` for what it shows: it lays out its data once,
  when it mounts.
*/
export default function ConnectionsGraph({ groups, alone, topic, onTopic, onPerson }) {
  const svgRef = useRef(null);
  const pressRef = useRef(null);
  const [, redraw] = useReducer((n) => n + 1, 0);
  const [pointed, setPointed] = useState(null);
  // Phones get a tall drawing and everyone else a wide one, so circles and names stay a
  // readable size. On a phone the drawing runs a few screens down, and the page scrolls past it.
  const [{ width, height }] = useState(() =>
    window.innerWidth < 700 ? { width: 480, height: 2000 } : { width: 1240, height: 880 },
  );
  const [graph] = useState(() => layOut({ groups, alone, width, height }));
  useEffect(() => graph.start(redraw), [graph]);

  const onPress = (node) => (e) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    pressRef.current = { node, x: e.clientX, y: e.clientY, dragging: false };
  };
  const onMove = (e) => {
    const press = pressRef.current;
    if (!press) return;
    const moved = Math.hypot(e.clientX - press.x, e.clientY - press.y);
    if (!press.dragging && moved < CLICK_DISTANCE) return;
    press.dragging = true;
    const box = svgRef.current.getBoundingClientRect();
    graph.drag(
      press.node,
      ((e.clientX - box.left) / box.width) * width,
      ((e.clientY - box.top) / box.height) * height,
    );
  };
  const onRelease = (e) => {
    const press = pressRef.current;
    if (!press) return;
    pressRef.current = null;
    const { node, dragging } = press;
    if (dragging) graph.drop(node);
    else if (e.type === "pointercancel") return;
    else if (node.person) onPerson(node.person);
    else onTopic(topic === node.topic ? null : node.topic);
  };

  // Lit: whatever the pointer is on, or else the chosen topic, and everything linked to it.
  const focus = pointed ?? (topic && `topic:${topic}`);
  const lit = new Set([focus]);
  if (focus) {
    for (const { source, target } of graph.links) {
      if (source.id === focus) lit.add(target.id);
      if (target.id === focus) lit.add(source.id);
    }
  }
  const faded = (isLit) => (focus && !isLit ? " is-faded" : "");

  return (
    <svg
      ref={svgRef}
      className="portal-graph"
      viewBox={`0 0 ${width} ${height}`}
      aria-hidden="true"
      onPointerMove={onMove}
      onPointerUp={onRelease}
      onPointerCancel={onRelease}
    >
      <clipPath id="portal-face">
        <circle r={PERSON_RADIUS} />
      </clipPath>

      {graph.links.map(({ source, target }) => (
        <line
          key={`${source.id}-${target.id}`}
          className={faded(source.id === focus || target.id === focus)}
          x1={source.x}
          y1={source.y}
          x2={target.x}
          y2={target.y}
        />
      ))}
      {graph.nodes.map((node) => (
        <g
          key={node.id}
          className={(node.topic ? "is-topic" : "is-person") + faded(lit.has(node.id))}
          transform={`translate(${node.x} ${node.y})`}
          onPointerDown={onPress(node)}
          onPointerEnter={(e) => e.pointerType === "mouse" && setPointed(node.id)}
          onPointerLeave={() => setPointed(null)}
        >
          <circle r={node.r} />
          {node.topic ? (
            <text dy="0.35em">{node.count}</text>
          ) : (
            <>
              {node.person.image === "/emblem.svg" ? (
                // No photo: the club's emblem, whole and a little smaller than the circle.
                <image
                  href={node.person.image}
                  x={-EMBLEM_HALF}
                  y={-EMBLEM_HALF}
                  width={EMBLEM_HALF * 2}
                  height={EMBLEM_HALF * 2}
                />
              ) : (
                <image
                  href={node.person.image}
                  x={-PERSON_RADIUS}
                  y={-PERSON_RADIUS}
                  width={PERSON_RADIUS * 2}
                  height={PERSON_RADIUS * 2}
                  preserveAspectRatio="xMidYMid slice"
                  clipPath="url(#portal-face)"
                />
              )}
              <circle className="portal-graph-ring" r={PERSON_RADIUS} />
            </>
          )}
        </g>
      ))}
      {/* Names go last, so no circle or line covers them. */}
      {graph.nodes.map((node) => (
        <text
          key={node.id}
          className={`portal-graph-label${node.topic ? " is-topic-name" : ""}${faded(lit.has(node.id))}`}
          x={node.x}
          y={node.y + node.r + (node.topic ? 17 : 13)}
        >
          {node.topic ?? node.person.name.split(" ")[0]}
        </text>
      ))}
    </svg>
  );
}
