import { useEffect, useState } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { APPLICATION_FORM_URL } from "./applicationConfig";
import {
  applicationRounds,
  NEXT_RECRUITMENT_SEASON,
  RECRUITMENT_OPEN,
  recruitmentEvents as events,
} from "./recruitmentEvents";
import Words from "./Words";
import "./Recruitment.css";

const FAQ = [
  {
    question: "Who can apply?",
    answer: "Undergraduates of every year and every major, and exchange students.",
  },
  {
    question: "Do I need a company or an idea?",
    answer: "No. New member education is where you find one and test it.",
  },
  {
    question: "How many events should I attend?",
    answer: "We recommend at least one, to meet the brothers and learn more about us.",
  },
  {
    question: "What is new member education?",
    answer:
      "Your first semester in ENT: learning entrepreneurship, getting to know the brotherhood, and presenting at the Pitch Competition.",
  },
];

/* One dated row of the timeline or the rounds. The title is a real button, so the details open
   with a click, Enter or Space and screen readers announce it. */
function DatedRow({ id, date, item, open, onToggle }) {
  const bodyId = `${id}-details`;
  return (
    <li id={id}>
      <span className="recruit-date">{date}</span>
      <div>
        <button type="button" aria-expanded={open} aria-controls={bodyId} onClick={onToggle}>
          {item.title}
        </button>
        <p>
          {item.meta}
          {item.tag && item.url && (
            <>
              {" "}
              <a className="ent-link" href={item.url} target="_blank" rel="noopener noreferrer">
                {item.tag}
              </a>
            </>
          )}
        </p>
        {open && item.body && <p id={bodyId}>{item.body}</p>}
      </div>
    </li>
  );
}

/** The season's events and rounds, with their dates. Only while recruitment is open. */
function Season() {
  const [openId, setOpenId] = useState(null);
  const location = useLocation();
  const navigate = useNavigate();
  const toggle = (id) => setOpenId(openId === id ? null : id);

  // From the event popup's "View timeline": open that event and scroll to it.
  useEffect(() => {
    const index = location.state?.focusEventIndex;
    if (typeof index !== "number" || !events[index]) return undefined;
    const timer = window.setTimeout(() => {
      const id = `recruitment-event-${index}`;
      setOpenId(id);
      document.getElementById(id)?.scrollIntoView({ behavior: "smooth", block: "center" });
      // Cleared, so a reload or Back doesn't do it again.
      navigate(".", { replace: true, state: {} });
    }, 150);
    return () => window.clearTimeout(timer);
  }, [location.state, navigate]);

  return (
    <>
      <section className="ent-section recruit-split" aria-labelledby="recruit-events">
        <h2 id="recruit-events">Meet us first</h2>
        <ol className="recruit-rows">
          {events.map((event, i) => {
            const id = `recruitment-event-${i}`;
            return (
              <DatedRow
                key={event.title}
                id={id}
                date={event.date}
                item={event}
                open={openId === id}
                onToggle={() => toggle(id)}
              />
            );
          })}
        </ol>
      </section>
      <section className="ent-section recruit-split" aria-labelledby="recruit-rounds">
        <h2 id="recruit-rounds">Then apply</h2>
        <ol className="recruit-rows">
          {applicationRounds.map((round, i) => {
            const id = `recruitment-round-${i}`;
            return (
              <DatedRow
                key={round.title}
                id={id}
                date={`${round.month} ${round.day}`}
                item={round}
                open={openId === id}
                onToggle={() => toggle(id)}
              />
            );
          })}
        </ol>
      </section>
    </>
  );
}

/** /recruitment. `open` comes from recruitmentEvents.js; tests set it. */
export default function Recruitment({ open = RECRUITMENT_OPEN }) {
  return (
    <main className="ent-page recruit-page">
      <section className="recruit-intro" aria-labelledby="recruit-title">
        <div>
          <h1 id="recruit-title">
            <Words>{`${NEXT_RECRUITMENT_SEASON} recruitment`}</Words>
          </h1>
          {open ? (
            <>
              <p>You don’t need a company to join. Come meet us, then apply.</p>
              <a
                className="ent-button"
                href={APPLICATION_FORM_URL}
                target="_blank"
                rel="noopener noreferrer"
              >
                Apply to ENT
              </a>
            </>
          ) : (
            <>
              <p>
                Applications aren’t open yet. The dates and the application will be here as soon as
                they are set.
              </p>
              <div className="recruit-ways">
                <a
                  className="ent-button"
                  href="https://www.instagram.com/entcornell"
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  Follow @entcornell
                </a>
                <Link className="ent-link" to="/contact">
                  Ask us something
                </Link>
              </div>
            </>
          )}
        </div>
        <img
          src="/images/recruitment/clubfest.webp"
          alt="Two ENT members talking with a student at Clubfest"
          width="1600"
          height="1200"
          fetchPriority="high"
        />
      </section>

      {open && <Season />}

      <section className="ent-section recruit-split" aria-labelledby="recruit-faq">
        <h2 id="recruit-faq">Good to know</h2>
        <dl className="recruit-faq">
          {FAQ.map(({ question, answer }) => (
            <div key={question}>
              <dt>{question}</dt>
              <dd>{answer}</dd>
            </div>
          ))}
        </dl>
      </section>
    </main>
  );
}
