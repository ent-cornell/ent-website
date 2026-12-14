import React, { useEffect, useState } from "react";
import "./Brothers.css";
import ApplyNowButton from "./ApplyNowButton";
import BrotherCard from "./BrotherCard";

const visible = (members) => members.filter((m) => !m.hidden);

export default function Members() {
  // The portal's public feed, or the static list when the feed fails or lists nobody. Nothing
  // shows while it loads, so a member who turned their card off is never shown from the static
  // list on the way. The feed's code loads only with this page, and the static list only when
  // it is needed, so neither adds to the download of every other page.
  const [page, setPage] = useState(null);

  useEffect(() => {
    let live = true;
    import("./brothersFeed")
      .then(({ loadBrothers }) => loadBrothers())
      .catch(() => null)
      .then((shown) => shown ?? import("./BrothersData"))
      .then(({ eboard, brotherhood }) => ({ eboard, brotherhood }))
      // The static list can't load either only when the site's own files can't: offline, or a
      // tab opened before a deploy that renamed them. A reload fetches them again.
      .catch(() => ({ eboard: [], brotherhood: [], failed: true }))
      .then((shown) => live && setPage(shown));
    return () => {
      live = false;
    };
  }, []);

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
        {page && visible(page.eboard).length > 0 && (
          <>
            <h2 className="m-section-title">EXECUTIVE BOARD</h2>
            <div className="m-card-grid">
              {visible(page.eboard).map((m, i) => (
                <BrotherCard key={m.id ?? `e-${i}`} {...m} showRole />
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
              {visible(group.members).map((m, i) => (
                <BrotherCard key={m.id ?? `${group.className}-${i}`} {...m} />
              ))}
            </div>
          </section>
        ))}
      </main>
    </div>
  );
}
