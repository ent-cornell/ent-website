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
          This page is about the member portal, where brothers and alumni find each other: what it
          keeps about you, who sees it and how to change it. What we count when you visit this site
          is at the end.
        </p>

        <section aria-labelledby="privacy-what">
          <h2 id="privacy-what">What the portal stores</h2>
          <ul>
            <li>
              What Google sends when you sign in: your name, email address, profile picture and
              Google account ID. We also keep when you last signed in and, while an admin hasn't let
              you in yet, the note you send them.
            </li>
            <li>The profile you add: things like your class, major, work, interests and links.</li>
            <li>
              Public professional information, like your title, company or LinkedIn page, that we
              fill in from public sources. On your Profile page it stays marked until you confirm or
              change it; other brothers see it without the mark.
            </li>
            <li>
              Sign-in records: when an account signed in or typed an invite code (never the code
              itself), with a scrambled (hashed) form of its IP address. We keep them for 180 days.
            </li>
            <li>
              A change history: who added or changed which fields of a profile, venture or other
              record and when, with a hashed IP address, but never what they typed. Each record also
              shows who created it and who last changed it. We keep this for as long as the portal
              runs.
            </li>
          </ul>
        </section>

        <section aria-labelledby="privacy-why">
          <h2 id="privacy-why">Why</h2>
          <p>
            So brothers and alumni can find each other, see what everyone is building and keep in
            touch. The sign-in records and the change history keep accounts safe and show who
            changed what.
          </p>
        </section>

        <section aria-labelledby="privacy-who">
          <h2 id="privacy-who">Who sees it</h2>
          <p>
            Signed-in brothers, and the admins who run the portal. Emails, NetIDs, what members and
            ventures are looking for, pitch decks and funding are shown only to members signed in
            with their own account.
          </p>
          <p>
            Two parts are public. A venture that one of its founders, or an admin, marks "Show on
            entcornell.com" appears within a few minutes on our{" "}
            <Link to="/studentVentures">Student Ventures</Link> page for anyone to see: its name,
            description, links and logo, details such as its sectors, city, programs and awards, and
            the names of its founders. A new venture starts unmarked, an admin can take a venture
            off that page at any time, and unmarking it takes it off within a few minutes. A logo is
            a picture its founders uploaded for it, never a member's profile photo. While the page
            loads, and when the portal can't be reached, it shows a list of ventures the club keeps
            by hand on the site.
          </p>
          <p>
            A current member can also choose to show a profile card on our{" "}
            <Link to="/brothers">Brothers</Link> page, from "Show my profile on entcornell.com" on
            their Profile page. Within a few minutes of turning it on, anyone can see the card: the
            member's name, photo, pledge class, graduation year, majors and minors, campus
            involvement and hobbies, an e-board role if they hold one, and their email only if they
            choose to show it. Cards start off, alumni and hidden profiles never show, an admin can
            take a card off the page at any time, and turning the card off takes it off that page
            within a few minutes. When the portal can't be reached or lists nobody, the page shows a
            list the club keeps by hand on the site instead. The club can also add a card by hand
            for a member who asks for one. A member can ask an admin to take either off the page.
            Nothing else in the portal is public.
          </p>
        </section>

        <section aria-labelledby="privacy-google">
          <h2 id="privacy-google">Your Google data</h2>
          <p>
            We use your Google name, email and picture to sign you in and to start your profile.
            Until you have a profile, your Google name shows as the author of what you add. We never
            sell what Google sends or share it outside the portal.
          </p>
        </section>

        <section aria-labelledby="privacy-changes">
          <h2 id="privacy-changes">Changes and deletion</h2>
          <p>
            You can edit your profile yourself on the portal's Profile page. To change anything
            else, or to leave the portal, email{" "}
            <a href={`mailto:${EMAIL}?subject=${encodeURIComponent("Portal privacy request")}`}>
              {EMAIL}
            </a>
            .
          </p>
          <p>
            When you leave, an admin turns off your account and deletes your profile, so no brother
            sees it again. The portal can't yet erase it completely: the deleted profile stays in
            the database, where only admins can see or restore it, our daily backups keep copies for
            up to 35 days, and the change history keeps your name.
          </p>
        </section>

        <section aria-labelledby="privacy-visits">
          <h2 id="privacy-visits">Visits to this site</h2>
          <p>
            We count visits to entcornell.com with Vercel Web Analytics, to learn which pages are
            useful and how people find us, above all during recruitment. For each page you open it
            records the page and the time, the site you came from, your approximate location
            (country, region and city) and your browser, system and type of device.
          </p>
          <p>
            It uses no cookies and doesn't tell us who you are. Visits are told apart by a code made
            from your browser's request, which is discarded after 24 hours. What you search for or
            filter by on the site is not sent.
          </p>
          <p>
            This site sets no cookies of its own. It remembers a few things in your browser until
            you close the tab, like whether you have seen an event notice. Vercel, which hosts the
            site, and Google, which provides its typeface, receive your IP address to send you those
            files.
          </p>
        </section>
      </article>
    </main>
  );
}
