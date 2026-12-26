import { Link } from "react-router-dom";
import { NEXT_RECRUITMENT_SEASON } from "../recruitmentEvents";
import Facts from "../Facts";
import Words from "../Words";
import { featuredVentures } from "./homeData";
import Moments from "./Moments";
import ShieldHero from "./ShieldHero";
import "./FoundersHome.css";

// The home page shows a real piece of each part of ENT, and each part links to its own page
// (docs/decisions/2026-12-26-redesign.md).
export default function FoundersHome() {
  return (
    <main className="ent-page">
      <ShieldHero />

      <section className="ent-section home-intro">
        <p className="home-lead">
          <Words>
            Our members start real companies, and they do it together. ENT is where they find an
            idea, test it, and meet the people to build it with.
          </Words>
        </p>
        <Facts />
      </section>

      <section className="ent-section" aria-labelledby="home-ventures">
        <div className="home-heading">
          <h2 id="home-ventures">Started by our members</h2>
          <Link className="ent-link" to="/studentVentures">
            See every venture
          </Link>
        </div>
        <ul className="home-ventures">
          {featuredVentures.map(({ name, line, founders, site, image }) => (
            <li key={name} className="ent-rise">
              <a href={site} target="_blank" rel="noopener noreferrer">
                <div className="home-photo">
                  <img src={image} alt="" width="800" height="1000" loading="lazy" />
                </div>
                <h3>{name}</h3>
                <p>{line}</p>
                <p className="home-founders">{founders}</p>
              </a>
            </li>
          ))}
        </ul>
      </section>

      <section className="ent-section home-nme" aria-labelledby="home-nme">
        <figure className="ent-rise">
          <img
            src="/images/home/jad-pitch.webp"
            alt="Jad Alsouss in a blue suit, smiling at the audience as he presents"
            width="1500"
            height="1200"
            loading="lazy"
          />
          <figcaption>Jad Alsouss at our Pitch Competition, fall 2025</figcaption>
        </figure>
        <div>
          <h2 id="home-nme">From an idea to a pitch</h2>
          <p>
            Every new member finds an idea, tests it with real people and pitches it to a panel of
            industry professionals.
          </p>
          <Link className="ent-link" to="/about">
            How new member education works
          </Link>
        </div>
      </section>

      <section className="home-market" aria-labelledby="home-market">
        <img
          src="/images/home/market.webp"
          alt="Students around the Creators’ Market tables, with Cornell’s clock tower behind them"
          width="2880"
          height="1620"
          loading="lazy"
        />
        <div>
          <h2 id="home-market">A market for every maker at Cornell</h2>
          <p>
            We run the Cornell Creators’ Market, bring speakers to campus, judge Fish Tank for
            Ithaca’s young entrepreneurs and raise money for good causes.
          </p>
          <Link className="ent-link" to="/about">
            What we do on campus
          </Link>
        </div>
      </section>

      <section className="ent-section" aria-labelledby="home-brothers">
        <div className="home-heading">
          <h2 id="home-brothers">Founders first, brothers for good</h2>
          <Link className="ent-link" to="/brothers">
            Meet the brothers
          </Link>
        </div>
        <Moments />
      </section>

      <section className="home-join" aria-labelledby="home-join">
        <h2 id="home-join">Come build with us</h2>
        <div>
          <p>
            {NEXT_RECRUITMENT_SEASON} recruitment welcomes undergraduates of every year. You don’t
            need a company yet.
          </p>
          <div className="home-join-ways">
            <Link className="ent-button" to="/recruitment">
              How to join
            </Link>
            <Link className="ent-link" to="/contact">
              Not a student? Work with us
            </Link>
          </div>
        </div>
      </section>
    </main>
  );
}
