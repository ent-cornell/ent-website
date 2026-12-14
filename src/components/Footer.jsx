import React from "react";
import "./Footer.css";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import { faEnvelope } from "@fortawesome/free-solid-svg-icons";
import { faInstagram, faLinkedinIn } from "@fortawesome/free-brands-svg-icons";
import { Link } from "react-router-dom";

const Footer = () => {
  return (
    <footer className="site-footer">
      <div className="footer-inner">
        <div className="footer-left">
          <Link to="/" className="footer-brand" aria-label="Epsilon Nu Tau home">
            <img src="/logo_new.svg" alt="ENT Logo" className="footer-logo" />
          </Link>
          <p className="footer-registration">
            This organization is a registered student organization of Cornell University.
          </p>
          <a
            className="footer-equal-education"
            href="https://hr.cornell.edu/about/workplace-rights/equal-education-and-employment"
            target="_blank"
            rel="noopener noreferrer"
          >
            Equal Education and Employment
          </a>
        </div>

        <div className="footer-right">
          <nav className="footer-nav" aria-label="Footer">
            <div className="footer-links">
              <Link to="/">Home</Link>
              <Link to="/about">About</Link>
              <Link to="/studentVentures">Ventures</Link>
              <Link to="/recruitment">Recruitment</Link>
              <Link to="/brothers">Brothers</Link>
            </div>
            {/* Pages the navbar leaves out: this is the only way to reach them. */}
            <div className="footer-links">
              <Link to="/Values">Values</Link>
              <Link to="/SBC">SBC</Link>
              <Link to="/newsletter">Newsletter</Link>
              <Link to="/portal">Member Portal</Link>
              <Link to="/privacy">Privacy</Link>
            </div>
          </nav>

          <div className="footer-socials">
            <a
              aria-label="Instagram"
              href="https://www.instagram.com/entcornell"
              target="_blank"
              rel="noopener noreferrer"
            >
              <FontAwesomeIcon icon={faInstagram} />
            </a>
            <a
              aria-label="LinkedIn"
              href="https://www.linkedin.com/company/epsilon-nu-tau"
              target="_blank"
              rel="noopener noreferrer"
            >
              <FontAwesomeIcon icon={faLinkedinIn} />
            </a>
            <a aria-label="Email" href="mailto:ent.cornell@gmail.com">
              <FontAwesomeIcon icon={faEnvelope} />
            </a>
          </div>
        </div>
      </div>

      <div className="footer-bottom">
        <p>© {CURRENT_YEAR} Epsilon Nu Tau</p>
      </div>
    </footer>
  );
};

// Computed once at load: the site is rebuilt far more often than the year changes.
const CURRENT_YEAR = new Date().getFullYear();

export default Footer;
