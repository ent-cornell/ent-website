import React from "react";

/**
 * One brother's card on /brothers, also the preview on the portal's Account page. The email
 * line and the Contact button show only when there is an email.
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
        <p className="m-line">
          <span>Year:</span> {year}
        </p>
        <p className="m-line">
          <span>Major/Minor:</span> {major}
          {minors ? `; ${minors}` : ""}
        </p>
        <p className="m-line">
          <span>Involvements:</span> {involvement}
        </p>
        <p className="m-line">
          <span>Hobbies:</span> {hobbies}
        </p>
        {email && (
          <a className="m-btn" href={`mailto:${email}`}>
            Contact
          </a>
        )}
      </div>
    </article>
  );
}
