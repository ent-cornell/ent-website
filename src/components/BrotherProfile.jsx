import React from "react";
import { Link, useParams } from "react-router-dom";
import "./Brothers.css";
import BrotherDetails from "./BrotherDetails";
import { findBrother, useBrothersPage } from "./brothersPage";

/**
 * /brothers/<name>: one brother's own page, opened from their card on /brothers, from the same
 * list that page shows (brothersPage.js). A brother the list doesn't have (a mistyped link, or a
 * member who took their card off the site) gets a note and a way back.
 */
export default function BrotherProfile() {
  const { slug } = useParams();
  const page = useBrothersPage();
  const brother = page && !page.failed ? findBrother(page, slug) : null;

  return (
    <div className="members-page">
      <main className="m-container m-profile-page" aria-busy={page === null}>
        <Link className="m-back" to="/brothers">
          All brothers
        </Link>
        {page === null && <p className="m-loading">Loading.</p>}
        {page?.failed && (
          <div className="m-profile-note">
            <h1 className="m-profile-name">This page didn't load</h1>
            <p>
              <a href={`/brothers/${encodeURIComponent(slug ?? "")}`}>Reload the page</a> to try
              again.
            </p>
          </div>
        )}
        {page && !page.failed && !brother && (
          <div className="m-profile-note">
            <h1 className="m-profile-name">Brother not found</h1>
            <p>
              This brother isn't on the site. The link may be mistyped, or they took their card off
              the site. <Link to="/brothers">See all brothers</Link>.
            </p>
          </div>
        )}
        {brother && <BrotherDetails {...brother} />}
      </main>
    </div>
  );
}
