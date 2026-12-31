import React, { useEffect } from "react";
import { Link, useLocation, useNavigate, useParams } from "react-router-dom";
import "./Brothers.css";
import BrotherDetails from "../shared/BrotherDetails";
import { findBrother, useBrothersPage } from "./brothersPage";
import { tabTitle } from "../pageMeta";

/**
 * /brothers/<name>: one brother's own page, opened from their card on /brothers, from the same
 * list that page shows (brothersPage.js). A brother the list doesn't have (a mistyped link, or a
 * member who took their card off the site) gets a note and a way back.
 */
export default function BrotherProfile() {
  const { slug } = useParams();
  const { state } = useLocation();
  const navigate = useNavigate();
  const [page, onPhotoError] = useBrothersPage();
  const brother = page && !page.failed ? findBrother(page, slug) : null;

  const name = brother?.name;
  useEffect(() => {
    if (name) document.title = tabTitle(name);
  }, [name]);

  // Opened from a card on /brothers (BrotherCard), "All brothers" goes back the way the
  // browser's Back button does, so the grid opens where the visitor left it. A click meant for
  // a new tab or window keeps the plain link.
  const back = (event) => {
    if (state?.fromBrothers !== true || event.button !== 0) return;
    if (event.metaKey || event.altKey || event.ctrlKey || event.shiftKey) return;
    event.preventDefault();
    navigate(-1);
  };

  return (
    <div className="ent-page members-page">
      {/* The photo's error passes through here, as every photo's does on /brothers. */}
      <main
        className="m-container m-profile-page"
        aria-busy={page === null}
        onErrorCapture={onPhotoError}
      >
        <Link className="m-back" to="/brothers" onClick={back}>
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
