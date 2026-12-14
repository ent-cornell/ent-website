import React from "react";

const filled = (value) => String(value ?? "").trim() !== "";

/**
 * One brother's card on /brothers, also the preview on the portal's Account page. The email
 * line and the Contact button show only when there is an email, and a row the member left empty
 * is left out.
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
        {filled(year) && (
          <p className="m-line">
            <span>Year:</span> {year}
          </p>
        )}
        {(filled(major) || filled(minors)) && (
          <p className="m-line">
            <span>Major/Minor:</span> {[major, minors].filter(filled).join("; ")}
          </p>
        )}
        {filled(involvement) && (
          <p className="m-line">
            <span>Involvements:</span> {involvement}
          </p>
        )}
        {filled(hobbies) && (
          <p className="m-line">
            <span>Hobbies:</span> {hobbies}
          </p>
        )}
        {email && (
          <a className="m-btn" href={`mailto:${email}`}>
            Contact
          </a>
        )}
      </div>
    </article>
  );
}
