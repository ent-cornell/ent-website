import React, { useState, useEffect, useId, useRef } from "react";
import { Link, NavLink, useLocation } from "react-router-dom";
import "./NavBar.css";

export default function Navbar() {
  const [menuOpen, setMenuOpen] = useState(false);
  const { pathname } = useLocation();
  const [header, setHeader] = useState("page");
  const isHome = pathname === "/";
  const navRef = useRef(null);
  const menuButtonRef = useRef(null);
  const menuId = useId();

  const closeMenu = () => {
    setMenuOpen(false);
  };

  // While the phone menu is open the page behind it holds still, and Escape or a tap outside
  // the navbar closes it. Escape gives focus back to the menu button.
  useEffect(() => {
    if (!menuOpen) return undefined;
    const { body } = document;
    const overflow = body.style.overflow;
    body.style.overflow = "hidden";
    const onKey = (e) => {
      if (e.key !== "Escape") return;
      setMenuOpen(false);
      menuButtonRef.current?.focus();
    };
    const onPointerDown = (e) => {
      if (!navRef.current?.contains(e.target)) setMenuOpen(false);
    };
    document.addEventListener("keydown", onKey);
    document.addEventListener("pointerdown", onPointerDown);
    return () => {
      body.style.overflow = overflow;
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("pointerdown", onPointerDown);
    };
  }, [menuOpen]);

  // Close menus when resizing back to desktop
  useEffect(() => {
    const onResize = () => {
      if (window.innerWidth > 768) {
        setMenuOpen(false);
      }
    };
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);

  // The home page's hero says what the navbar lies on (`data-header`, ShieldHero.jsx). Watching
  // that, rather than the scroll, keeps the two in step.
  useEffect(() => {
    const hero = isHome ? document.querySelector(".home-hero") : null;
    if (!hero) return undefined;
    const update = () => setHeader(hero.dataset.header);
    update();
    const observer = new MutationObserver(update);
    observer.observe(hero, { attributes: true, attributeFilter: ["data-header"] });
    return () => observer.disconnect();
  }, [isHome]);

  const classes = ["navbar"];
  // The contact page is sky from the top of the window down.
  if (/^\/contact\/?$/i.test(pathname)) classes.push("navbar-sky");
  if (isHome) classes.push("navbar-home");
  if (isHome && (header === "past" || menuOpen)) classes.push("navbar-home-solid");
  else if (isHome && header === "photo") classes.push("navbar-home-photo");
  else if (isHome && header === "menu") classes.push("navbar-home-menu");

  return (
    <nav ref={navRef} className={classes.join(" ")}>
      {/* LEFT LOGO: back to the home page, or to its top when already there. */}
      <div className="nav-left">
        <Link
          to="/"
          className="nav-logo"
          onClick={() => {
            closeMenu();
            if (isHome) window.scrollTo(0, 0);
          }}
        >
          <img src="/logo_new.svg" alt="ENT home" className="logo-img" />
        </Link>
      </div>

      {/* HAMBURGER */}
      <button
        ref={menuButtonRef}
        className={`hamburger ${menuOpen ? "is-open" : ""}`}
        aria-label="Toggle menu"
        aria-expanded={menuOpen}
        aria-controls={menuId}
        onClick={() => setMenuOpen((o) => !o)}
      >
        <span className="bar" />
        <span className="bar" />
        <span className="bar" />
      </button>

      {/* NAV LINKS */}
      <ul id={menuId} className={`nav-links ${menuOpen ? "open" : ""}`}>
        <li>
          <NavLink to="/" end onClick={closeMenu}>
            Home
          </NavLink>
        </li>

        <li>
          <NavLink to="/about" onClick={closeMenu}>
            About
          </NavLink>
        </li>

        <li>
          <NavLink to="/studentVentures" onClick={closeMenu}>
            Ventures
          </NavLink>
        </li>

        <li>
          <NavLink to="/recruitment" onClick={closeMenu}>
            Recruitment
          </NavLink>
        </li>

        <li>
          <NavLink to="/brothers" onClick={closeMenu}>
            Brothers
          </NavLink>
        </li>
        <li>
          <Link className="ent-button nav-contact" to="/contact" onClick={closeMenu}>
            Contact us
          </Link>
        </li>
      </ul>
    </nav>
  );
}
