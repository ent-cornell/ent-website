import React, { useEffect, useLayoutEffect, useRef } from "react";
import { useLocation, useNavigationType } from "react-router-dom";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import { faLinkedinIn } from "@fortawesome/free-brands-svg-icons";
import "./Brothers.css";
import BrotherCard from "../shared/BrotherCard";
import { useBrothersPage } from "./brothersPage";
import Words from "./Words";

/**
 * /brothers: the Executive Board, then every pledge class, as a grid of square photos with the
 * name and one line under each. Each card opens the brother's own page (BrotherProfile.jsx).
 */
// Where the visitor was on the page when they opened a brother's page, and which visit to the
// page that was, so only coming back to that same visit returns there. React Router reports a
// new visit by address (typed, bookmarked or from another site) as POP too, like Back.
const SPOT = "brothers-scroll";
const CARD = "a.m-card-link";

// A visit is its entry in the browser's history, which Back and Forward bring back: React
// Router's key for it. The first page a tab loads has the key "default" whatever the visit, so
// that entry gets a mark of its own, written next to React Router's fields, which stay as they
// are.
function visitOf(key) {
  if (key && key !== "default") return key;
  try {
    const state = window.history.state;
    const kept = state && typeof state === "object" ? state : {};
    if (typeof kept.brothersVisit === "string") return kept.brothersVisit;
    const mark = Math.random().toString(36).slice(2, 10);
    window.history.replaceState({ ...kept, brothersVisit: mark }, "");
    return mark;
  } catch {
    return null;
  }
}

function remember(visit, spot, card) {
  try {
    if (!visit || !spot) sessionStorage.removeItem(SPOT);
    else sessionStorage.setItem(SPOT, JSON.stringify({ visit, spot, card }));
  } catch {
    // Storage can be off (a private window): Back then opens the page at its top.
  }
}

function remembered(visit) {
  try {
    const saved = JSON.parse(sessionStorage.getItem(SPOT) ?? "null");
    const spot = Number(saved?.spot);
    return visit && saved?.visit === visit && spot > 0 ? { spot, card: saved.card } : null;
  } catch {
    return null;
  }
}

// The card that has focus, by its place among the cards and the page it opens: an e-board
// member has two cards that open the same page.
function focusedCard() {
  const link = document.activeElement?.closest?.(CARD);
  if (!link) return undefined;
  const index = [...document.querySelectorAll(CARD)].indexOf(link);
  return { index, href: link.getAttribute("href") };
}

function focusCard(card) {
  const link = document.querySelectorAll(CARD)[card?.index];
  if (link && link.getAttribute("href") === card.href) link.focus({ preventScroll: true });
}

export default function Members() {
  // The portal's public feed, or the static list when the feed fails or lists nobody
  // (brothersPage.js). Nothing shows while it loads, unless the feed gave a list earlier in the
  // tab.
  const [page, onPhotoError] = useBrothersPage();
  const arrival = useNavigationType();
  const { key } = useLocation();

  // A brother's page loads now, so a click on a card shows it at once.
  useEffect(() => {
    import("./BrotherProfile").catch(() => {});
  }, []);

  // Leaving the page keeps the spot, before the next page opens at its top (ScrollToTop in
  // App.jsx); coming back to the same visit with Back, once the cards are there, returns to it
  // once. The card that was opened takes focus again, so the keyboard carries on from there.
  const visit = useRef(null);
  // Again whenever React Router writes the entry anew while the page stays: a link to /brothers
  // on /brothers itself (the navbar's, the footer's) gives it a new key.
  useLayoutEffect(() => {
    visit.current = visitOf(key);
  }, [key]);
  useLayoutEffect(
    () => () => {
      if (window.scrollY > 0) remember(visit.current, window.scrollY, focusedCard());
    },
    [],
  );
  useEffect(() => {
    if (!page) return;
    const saved = arrival === "POP" ? remembered(visit.current) : null;
    remember(null);
    if (!saved) return;
    window.scrollTo(0, saved.spot);
    focusCard(saved.card);
  }, [page, arrival]);

  return (
    <div className="ent-page members-page">
      <header className="members-intro">
        <div>
          <h1>
            <Words>Meet the brothers</Words>
          </h1>
        </div>
        <img
          src="/images/brothers-vineyard.webp"
          alt="The chapter together in a vineyard at sunset"
          width="2048"
          height="1000"
          fetchPriority="high"
        />
      </header>

      {/* Every photo's error passes through here, so the shared cards need no handler. */}
      <main className="m-container" aria-busy={page === null} onErrorCapture={onPhotoError}>
        {page === null && <p className="m-loading">Loading the brotherhood.</p>}
        {page?.failed && (
          <p className="m-loading">
            The brotherhood didn't load. <a href="/brothers">Reload the page</a> to try again.
          </p>
        )}
        {/* E-BOARD: left out while the portal lists nobody with an e-board role. */}
        {page && page.eboard.length > 0 && (
          <>
            <h2 className="m-section-title">Executive board</h2>
            <div className="m-card-grid">
              {page.eboard.map((m) => (
                <div className="m-board-card" key={`e-${m.slug}`}>
                  <BrotherCard {...m} showRole />
                  {m.linkedin && (
                    <a
                      className="m-board-linkedin"
                      href={m.linkedin}
                      target="_blank"
                      rel="noopener noreferrer"
                      aria-label={`${m.name} on LinkedIn`}
                    >
                      <FontAwesomeIcon icon={faLinkedinIn} />
                    </a>
                  )}
                </div>
              ))}
            </div>
          </>
        )}

        {/* BROTHERHOOD */}
        {page && !page.failed && <h2 className="m-section-title">Brotherhood</h2>}
        {page && page.brotherhood.length > 1 && (
          <nav className="m-class-links" aria-label="Pledge classes">
            {page.brotherhood.map((group, gi) => (
              <a key={group.className ?? gi} href={`#class-${gi}`}>
                {group.className}
              </a>
            ))}
          </nav>
        )}
        {page?.brotherhood.map((group, gi) => (
          <section className="m-class-block" key={group.className ?? gi}>
            <h3 className="m-class-title" id={`class-${gi}`}>
              {group.className}
            </h3>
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
