import React from "react";

const filled = (value) => String(value ?? "").trim() !== "";

/** A card's labeled line, left out when its value is empty. */
function Line({ label, children }) {
  if (!filled(children)) return null;
  return (
    <p className="m-line">
      <span>{label}:</span> {children}
    </p>
  );
}

/**
 * One brother's card on /brothers, also the preview on the portal's Account page. The email
 * line and the Contact button show only when there is an email, and a labeled line only when
 * it has a value.
 */
export default function BrotherCard({
  role,
  name,
  email,
  year,
  major,
  minors,
  involvement,
  hobbies,
  image,
  extra,
  showRole = false,
  style,
}) {
  return (
    <article className="m-card">
      <div className="m-card-media">
        <img src={image} style={style} alt={name} loading="lazy" />
      </div>
      <div className="m-card-body">
        {showRole && (
          <p className="m-role">
            <strong>{role}</strong>
          </p>
        )}
        {extra && <p className="member-extra">{extra}</p>}
        <p className="m-name">
          <strong>{name}</strong>
        </p>
        <p className="m-email-line">{email}</p>
        <Line label="Year">{year}</Line>
        <Line label="Major/Minor">{[major, minors].filter(filled).join("; ")}</Line>
        <Line label="Involvements">{involvement}</Line>
        <Line label="Hobbies">{hobbies}</Line>
        {email && (
          <a className="m-btn" href={`mailto:${email}`}>
            Contact
          </a>
        )}
      </div>
    </article>
  );
}
