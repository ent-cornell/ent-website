import Portrait from "./founders/Portrait";
import Words from "./Words";
import "./Contact.css";

const CONTACT_EMAIL = "ent.cornell@gmail.com";

export default function Contact() {
  return (
    <main className="ent-page contact-page">
      <div>
        <h1>
          <Words>Let’s build something together</Words>
        </h1>
        <p>
          Whether you’re a club, a company, a speaker or an alum, tell us what you have in mind.
        </p>
        <a className="ent-button" href={`mailto:${CONTACT_EMAIL}`}>
          {CONTACT_EMAIL}
        </a>
        <p className="contact-social">
          <a
            className="ent-link"
            href="https://www.instagram.com/entcornell"
            target="_blank"
            rel="noopener noreferrer"
          >
            Instagram
          </a>
          <a
            className="ent-link"
            href="https://www.linkedin.com/company/epsilon-nu-tau"
            target="_blank"
            rel="noopener noreferrer"
          >
            LinkedIn
          </a>
        </p>
      </div>
      <div className="contact-portrait" aria-hidden="true">
        <Portrait />
      </div>
    </main>
  );
}
