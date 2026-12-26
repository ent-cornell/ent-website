import { Link } from "react-router-dom";
import Facts from "./Facts";
import NmeSteps from "./NmeSteps";
import Words from "./Words";
import "./About.css";

const WORK = [
  {
    title: "Cornell Creators’ Market",
    text: "We run a market where students from all over Cornell, in ENT or not, show and sell what they make.",
    image: "/images/about/market.webp",
    alt: "Students walking past the Creators’ Market stands on the Arts Quad",
  },
  {
    title: "Speakers and workshops",
    text: "Founders, faculty and companies come to campus to talk, teach and work with our members.",
    image: "/images/about/speakers.webp",
    alt: "Four speakers on stage at ENT’s entrepreneurship faculty panel",
  },
  {
    title: "Philanthropy",
    text: "We raise money for good causes with events such as Pickle for a Purpose and our 5K.",
    image: "/images/about/philanthropy.webp",
    alt: "Five students together on the court at Pickle for a Purpose",
  },
  {
    title: "Youth mentorship",
    text: "Members mentor Ithaca’s young entrepreneurs and judge Fish Tank, their yearly pitch event.",
    image: "/images/about/fish-tank.webp",
    alt: "ENT members in maroon at the judges’ table at Fish Tank",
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
            real businesses, through new member education, mentorship and a brotherhood that builds
            together.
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

      <section>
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

      <section className="about-work" aria-labelledby="about-work-title">
        <h2 id="about-work-title">What we do for Cornell and Ithaca</h2>
        <ul>
          {WORK.map(({ title, text, image, alt }) => (
            <li key={title} className="ent-rise">
              <img src={image} alt={alt} width="1200" height="800" loading="lazy" />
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
