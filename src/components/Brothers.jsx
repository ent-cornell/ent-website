import React, { useEffect, useLayoutEffect } from "react";
import { useNavigationType } from "react-router-dom";
import "./Brothers.css";
import ApplyNowButton from "./ApplyNowButton";
import BrotherCard from "./BrotherCard";
import { useBrothersPage } from "./brothersPage";

/**
 * /brothers: the Executive Board, then every pledge class, as a grid of square photos with the
 * name and one line under each. Each card opens the brother's own page (BrotherProfile.jsx).
 */
// Where the visitor was on the page when they opened a brother's page, so Back returns there.
const SPOT = "brothers-scroll";

function remember(value) {
  try {
    if (value === null) sessionStorage.removeItem(SPOT);
    else sessionStorage.setItem(SPOT, String(value));
  } catch {
    // Storage can be off (a private window): Back then opens the page at its top.
  }
}

function remembered() {
  try {
    return Number(sessionStorage.getItem(SPOT)) || 0;
  } catch {
    return 0;
  }
}

export default function Members() {
  // The portal's public feed, or the static list when the feed fails or lists nobody
  // (brothersPage.js). Nothing shows while it loads.
  const page = useBrothersPage();
  const arrival = useNavigationType();

  // A brother's page loads now, so a click on a card shows it at once.
  useEffect(() => {
    import("./BrotherProfile").catch(() => {});
  }, []);

  // Leaving the page keeps the spot, before the next page opens at its top (ScrollToTop in
  // App.jsx); coming back with Back, once the cards are there, returns to it once.
  useLayoutEffect(
    () => () => {
      if (window.scrollY > 0) remember(window.scrollY);
    },
    [],
  );
  useEffect(() => {
    if (!page) return;
    const spot = arrival === "POP" ? remembered() : 0;
    remember(null);
    if (spot) window.scrollTo(0, spot);
  }, [page, arrival]);

  return (
    <div className="members-page">
      {/* HERO */}
      <section className="members-hero">
        <img src="/group-pics/ENTGroups-64.webp" alt="Members hero" className="members-hero-img" />

        <div className="members-hero-content">
          <h1>BROTHERS</h1>
          <p>GET TO KNOW OUR BROTHERHOOD</p>
          <ApplyNowButton />
        </div>
      </section>

      <main className="m-container" aria-busy={page === null}>
        {page === null && <p className="m-loading">Loading the brotherhood.</p>}
        {page?.failed && (
          <p className="m-loading">
            The brotherhood didn't load. <a href="/brothers">Reload the page</a> to try again.
          </p>
        )}
        {/* E-BOARD: left out while the portal lists nobody with an e-board role. */}
        {page && page.eboard.length > 0 && (
          <>
            <h2 className="m-section-title">EXECUTIVE BOARD</h2>
            <div className="m-card-grid">
              {page.eboard.map((m) => (
                <BrotherCard key={`e-${m.slug}`} {...m} showRole />
              ))}
            </div>
          </>
        )}

        {/* BROTHERHOOD */}
        {page && !page.failed && <h2 className="m-section-title">Brotherhood</h2>}
        {page?.brotherhood.map((group, gi) => (
          <section className="m-class-block" key={group.className ?? gi}>
            <h3 className="m-class-title">{group.className}</h3>
            <div className="m-card-grid">
              {group.members.map((m) => (
                <BrotherCard key={m.slug} {...m} />
              ))}
            </div>
          </section>
        ))}
      </main>
    </div>
  );
}
