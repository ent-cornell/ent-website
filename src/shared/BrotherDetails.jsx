import React from "react";
import { EMBLEM } from "./brotherText";
import "./BrotherCard.css";

const filled = (value) => String(value ?? "").trim() !== "";

/** A labeled line, left out when its value is empty. */
function Line({ label, children }) {
  if (!filled(children)) return null;
  return (
    <p className="m-line">
      <span>{label}:</span> {children}
    </p>
  );
}

/**
 * One brother's own page (BrotherProfile.jsx), also the Profile page's preview of it: the
 * photo, the name, the e-board role and the card's note, the pledge class and graduation year,
 * majors and minors, involvements and hobbies, and the email and a Contact button only when
 * there is an email. A line with no value is left out. `heading` is the name's element: the
 * page's h1, a lower heading inside another page.
 */
export default function BrotherDetails({
  name,
  role,
  extra,
  className,
  year,
  major,
  minors,
  involvement,
  hobbies,
  email,
  image,
  style,
  heading: Heading = "h1",
  showPhoto = true,
}) {
  const classLine = [className, filled(year) ? `Class of ${String(year).trim()}` : ""]
    .filter(filled)
    .join(" · ");
  return (
    <article className={showPhoto ? "m-profile" : "m-profile m-profile-text"}>
      {showPhoto && (
        <div className="m-profile-photo">
          <img
            src={image}
            style={style}
            alt={name}
            className={image === EMBLEM ? "m-card-emblem" : undefined}
          />
        </div>
      )}
      <div className="m-profile-body">
        {filled(role) && <p className="m-role">{role}</p>}
        <Heading className="m-profile-name">{name}</Heading>
        {filled(extra) && <p className="member-extra">{extra}</p>}
        {filled(classLine) && <p className="m-profile-class">{classLine}</p>}
        <Line label="Major">{major}</Line>
        <Line label="Minor">{minors}</Line>
        <Line label="Involvements">{involvement}</Line>
        <Line label="Hobbies">{hobbies}</Line>
        {email && (
          <>
            <p className="m-line">
              <span>Email:</span> <a href={`mailto:${email}`}>{email}</a>
            </p>
            <a className="m-btn" href={`mailto:${email}`}>
              Contact
            </a>
          </>
        )}
      </div>
    </article>
  );
}
