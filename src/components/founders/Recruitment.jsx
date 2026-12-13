import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { APPLICATION_FORM_URL } from "../applicationConfig";
import { NEXT_RECRUITMENT_SEASON } from "../recruitmentEvents";
// Drawn from the engraving in "True and Firm", A. B. Cornell's 1884 biography (public domain).
import portrait from "./ezra-cornell.txt?raw";

// True once the element has come into view.
function useSeen(ref) {
  // Without IntersectionObserver (old browsers, tests) the portrait is simply shown.
  const [seen, setSeen] = useState(() => typeof IntersectionObserver === "undefined");
  useEffect(() => {
    if (seen) return undefined;
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry.isIntersecting) setSeen(true);
      },
      { threshold: 0.25 },
    );
    observer.observe(ref.current);
    return () => observer.disconnect();
  }, [ref, seen]);
  return seen;
}

// Recruitment, minimal: one line and the way in on the left; on the right (wide screens
// only) Ezra Cornell, the university's founder, drawn in characters.
export default function Recruitment() {
  const portraitRef = useRef(null);
  const seen = useSeen(portraitRef);
  return (
    <section id="recruitment" className="fh-recruit" aria-labelledby="fh-recruit-title">
      <div className="fh-recruit-copy">
        <p className="fh-mono fh-eyebrow">{NEXT_RECRUITMENT_SEASON} recruitment</p>
        <h2 id="fh-recruit-title" className="fh-section-title">
          Your company starts here.
        </h2>
        <div className="fh-recruit-actions">
          <a
            className="fh-button"
            href={APPLICATION_FORM_URL}
            target="_blank"
            rel="noopener noreferrer"
          >
            Apply to ENT →
          </a>
          <Link className="fh-mono fh-text-link" to="/recruitment">
            Recruitment schedule →
          </Link>
        </div>
      </div>
      <div ref={portraitRef} className="fh-recruit-portrait" aria-hidden="true">
        <pre className={seen ? "is-seen" : undefined}>{portrait}</pre>
      </div>
    </section>
  );
}
