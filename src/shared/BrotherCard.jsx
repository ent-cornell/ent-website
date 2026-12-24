import React from "react";
import { Link } from "react-router-dom";
import { EMBLEM, cardLine } from "./brotherText";
import "./BrotherCard.css";

const filled = (value) => String(value ?? "").trim() !== "";

/**
 * One brother's card on /brothers, also the preview on the portal's Profile page: a square
 * photo, the name, then the e-board role (on the Executive Board) or the major and year, and the
 * card's note. With a `slug` the whole card links to the brother's own page (BrotherProfile).
 */
export default function BrotherCard({
  name,
  role,
  showRole = false,
  major,
  year,
  extra,
  image,
  style,
  slug,
}) {
  const line = showRole ? role : cardLine(major, year);
  const body = (
    <>
      <div className="m-card-media">
        {/* The name is the card's text, so the photo needs no description of its own. */}
        <img
          src={image}
          style={style}
          alt=""
          loading="lazy"
          className={image === EMBLEM ? "m-card-emblem" : undefined}
        />
      </div>
      <div className="m-card-body">
        <p className="m-name">{name}</p>
        {filled(line) && <p className={showRole ? "m-role" : "m-sub"}>{line}</p>}
        {filled(extra) && <p className="member-extra">{extra}</p>}
      </div>
    </>
  );
  return (
    <article className="m-card">
      {slug ? (
        // The brother's page then sends "All brothers" back to this spot on the grid.
        <Link className="m-card-link" to={`/brothers/${slug}`} state={{ fromBrothers: true }}>
          {body}
        </Link>
      ) : (
        body
      )}
    </article>
  );
}
