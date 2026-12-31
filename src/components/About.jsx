import { Link } from "react-router-dom";
import Facts from "./Facts";
import NmeSteps from "./NmeSteps";
import Words from "./Words";
import "./About.css";

// The chapter's year in order. Photos: public/images/about/year/<photo>.webp.
const YEAR = [
  {
    when: "Every semester",
    title: "Recruitment",
    text: "Clubfest, info sessions, coffee chats and a barbecue.",
    photo: "recruitment",
    alt: "Three members at Clubfest under rocket balloons",
  },
  {
    when: "Fall",
    title: "Creators’ Market",
    text: "Students from all over Cornell sell what they make at a market we run.",
    photo: "market",
    alt: "Students around the tables of the Creators’ Market",
  },
  {
    when: "Fall",
    title: "Speakers",
    text: "Founders, faculty and investors come to campus to talk with us.",
    photo: "speakers",
    alt: "Speakers on stage at ENT’s entrepreneurship faculty panel",
  },
  {
    when: "Fall",
    title: "Philanthropy",
    text: "A 5K, a pickleball tournament and more, for causes we care about.",
    photo: "skirun",
    alt: "Two members cheering in their Epsilon Nu Tau 5K shirts",
  },
  {
    when: "Fall",
    title: "New York trek",
    text: "A weekend of founders and startup events in the city.",
    photo: "new-york",
    alt: "The chapter by the river with the Manhattan skyline behind",
  },
  {
    when: "Fall",
    title: "Pitch Competition",
    text: "New members present what they built to a panel of judges.",
    photo: "pitch",
    alt: "A new member holding a certificate between two people in suits",
  },
  {
    when: "Spring",
    title: "Fish Tank",
    text: "We mentor Ithaca’s young entrepreneurs with YEM and judge their pitches.",
    photo: "fish-tank",
    alt: "ENT members at the judges’ table at Fish Tank",
  },
  {
    when: "Spring",
    title: "Spring retreat",
    text: "The whole chapter goes away for a weekend together.",
    photo: "retreat",
    alt: "The chapter cheering in a vineyard at sunset",
  },
];

const VALUES = [
  { title: "Brotherhood", text: "We show up for each other, long after the pitch." },
  { title: "Authenticity", text: "Come as you are, and build what you care about." },
  { title: "Passion", text: "We work on things we can’t stop thinking about." },
  { title: "Mentoring", text: "Whoever has done it before helps whoever is next." },
];

export default function About() {
  return (
    <main className="ent-page about-page">
      <section className="about-intro" aria-labelledby="about-title">
        <div className="about-intro-copy">
          <h1 id="about-title">
            <Words>Cornell’s entrepreneurship fraternity</Words>
          </h1>
          <p className="about-lead">
            Epsilon Nu Tau is a co-ed professional organization. We help students launch and sustain
            real businesses, through education, mentorship and a brotherhood that builds together.
          </p>
          <Link className="ent-button" to="/contact">
            Work with us
          </Link>
        </div>
        <img
          className="about-intro-photo"
          src="/images/about/chapter-flag.webp"
          alt="The chapter in suits on stone steps, holding a flag with the ENT logo"
          width="1800"
          height="1200"
          fetchPriority="high"
        />
      </section>

      <section className="about-story" aria-label="Our story">
        <p>
          Epsilon Nu Tau began in 2008 at the University of Dayton as the nation’s first
          entrepreneurship fraternity. Our chapter, Tau, started at Cornell in 2020.
        </p>
        <Facts />
      </section>

      <section className="about-nme" aria-labelledby="about-nme-title">
        <img
          src="/images/about/pitch-applause.webp"
          alt="People standing to applaud at the end of a pitch, under a screen that says thank you"
          width="1200"
          height="1500"
          loading="lazy"
        />
        <div>
          <h2 id="about-nme-title">From first idea to first pitch</h2>
          <p className="about-text">
            New member education teaches how to become a founder and grow a venture. It ends at our
            Pitch Competition, where new members show what they built.
          </p>
          <NmeSteps />
        </div>
      </section>

      <section className="about-year" aria-labelledby="about-year-title">
        <h2 id="about-year-title">A year at ENT</h2>
        <ol>
          {YEAR.map(({ when, title, text, photo, alt }) => (
            <li key={title} className="ent-rise">
              <img
                src={`/images/about/year/${photo}.webp`}
                alt={alt}
                width="900"
                height="1125"
                loading="lazy"
              />
              <h3>{title}</h3>
              <p className="about-when">{when}</p>
              <p>{text}</p>
            </li>
          ))}
        </ol>
      </section>

      <section className="about-values" aria-labelledby="about-values-title">
        <h2 id="about-values-title">What we value</h2>
        <ul>
          {VALUES.map(({ title, text }) => (
            <li key={title}>
              <h3>{title}</h3>
              <p>{text}</p>
            </li>
          ))}
        </ul>
      </section>

      <section className="about-next" aria-labelledby="about-next-title">
        <h2 id="about-next-title">Have an idea for us?</h2>
        <Link className="ent-button" to="/contact">
          Contact us
        </Link>
      </section>
    </main>
  );
}
