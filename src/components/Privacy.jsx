import { Link } from "react-router-dom";
import "./Privacy.css";

const EMAIL = "ent.cornell@gmail.com";

// What the member portal keeps, in plain words. Google asks for this page and for a link to
// it on the home page (the footer has one).
export default function Privacy() {
  return (
    <main className="privacy">
      <article className="privacy-inner">
        <p className="privacy-eyebrow">Epsilon Nu Tau</p>
        <h1>Privacy</h1>
        <p className="privacy-lead">
          This page is about the <Link to="/portal">member portal</Link>, where brothers and alumni
          find each other: what it keeps about you, who sees it and how to change it.
        </p>

        <section aria-labelledby="privacy-what">
          <h2 id="privacy-what">What the portal stores</h2>
          <ul>
            <li>Your name, email address and profile picture, when you sign in with Google.</li>
            <li>The profile you add: things like your class, major, work, interests and links.</li>
            <li>
              Public professional information, like your title, company or LinkedIn page, that we
              fill in from public sources. It stays marked until you confirm or change it.
            </li>
            <li>
              Sign-in records: when an account signed in and what it changed. We keep sign-in
              records for 180 days.
            </li>
          </ul>
        </section>

        <section aria-labelledby="privacy-why">
          <h2 id="privacy-why">Why</h2>
          <p>
            So brothers and alumni can find each other, see what everyone is building and keep in
            touch. The sign-in records keep accounts safe and show who changed what.
          </p>
        </section>

        <section aria-labelledby="privacy-who">
          <h2 id="privacy-who">Who sees it</h2>
          <p>
            Only signed-in brothers, and the admins who run the portal. Emails are shown only to
            members signed in with their own account. Nothing in the portal is public.
          </p>
        </section>

        <section aria-labelledby="privacy-google">
          <h2 id="privacy-google">Your Google data</h2>
          <p>
            We use what Google sends only to sign you in. We never sell it or share it with anyone.
          </p>
        </section>

        <section aria-labelledby="privacy-changes">
          <h2 id="privacy-changes">Changes and deletion</h2>
          <p>
            You can edit your profile yourself on the portal's Account page. To change anything
            else, or to have your account and profile deleted, email{" "}
            <a href={`mailto:${EMAIL}?subject=${encodeURIComponent("Portal privacy request")}`}>
              {EMAIL}
            </a>
            .
          </p>
        </section>
      </article>
    </main>
  );
}
