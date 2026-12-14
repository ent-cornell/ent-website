import React, { useEffect, useState } from "react";
import "./Brothers.css";
import ApplyNowButton from "./ApplyNowButton";
import BrotherCard from "./BrotherCard";
import { brotherhood, eboard } from "./BrothersData";

const visible = (members) => members.filter((m) => !m.hidden);

export default function Members() {
  // The static list at once, then the portal's public feed in its place if it lists anyone. The
  // feed's code loads only with this page.
  const [page, setPage] = useState({ eboard, brotherhood });

  useEffect(() => {
    let live = true;
    import("./brothersFeed")
      .then(({ loadBrothers }) => loadBrothers())
      .then((shown) => live && shown && setPage(shown))
      .catch(() => {});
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

      <main className="m-container">
        {/* E-BOARD: left out while the portal lists nobody with an e-board role. */}
        {visible(page.eboard).length > 0 && (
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
        <h2 className="m-section-title">Brotherhood</h2>
        {page.brotherhood.map((group, gi) => (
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
