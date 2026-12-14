import React, { useState, useEffect } from "react";
import { Link, NavLink, useLocation } from "react-router-dom";
import "./NavBar.css";

export default function Navbar() {
  const [menuOpen, setMenuOpen] = useState(false);
  const { pathname } = useLocation();
  const [pastSpotlight, setPastSpotlight] = useState(false);
  const isHome = pathname === "/";

  const closeMenu = () => {
    setMenuOpen(false);
  };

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

  // The hero writes its exit progress to the spotlight's --x. Watching that style, rather
  // than the scroll, means the navbar never reads a value the hero has yet to update.
  useEffect(() => {
    const spotlight = isHome ? document.querySelector(".fh-spot") : null;
    if (!spotlight) return undefined;

    const update = () => {
      const exit = Number.parseFloat(spotlight.style.getPropertyValue("--x")) || 0;
      setPastSpotlight(exit >= 0.99);
    };

    update();
    const observer = new MutationObserver(update);
    observer.observe(spotlight, { attributes: true, attributeFilter: ["style"] });
    return () => observer.disconnect();
  }, [isHome]);

  const classes = ["navbar"];
  if (isHome) classes.push("navbar-home");
  if (isHome && (pastSpotlight || menuOpen)) classes.push("navbar-home-solid");

  return (
    <nav className={classes.join(" ")}>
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
        className={`hamburger ${menuOpen ? "is-open" : ""}`}
        aria-label="Toggle menu"
        aria-expanded={menuOpen}
        onClick={() => setMenuOpen((o) => !o)}
      >
        <span className="bar" />
        <span className="bar" />
        <span className="bar" />
      </button>

      {/* NAV LINKS */}
      <ul className={`nav-links ${menuOpen ? "open" : ""}`}>
        <li>
          <NavLink to="/" end onClick={closeMenu}>
            HOME
          </NavLink>
        </li>

        <li>
          <NavLink to="/about" onClick={closeMenu}>
            ABOUT
          </NavLink>
        </li>

        <li>
          <NavLink to="/studentVentures" onClick={closeMenu}>
            VENTURES
          </NavLink>
        </li>

        <li>
          <NavLink to="/recruitment" onClick={closeMenu}>
            RECRUITMENT
          </NavLink>
        </li>

        <li>
          <NavLink to="/brothers" onClick={closeMenu}>
            BROTHERS
          </NavLink>
        </li>

        {/*
        <li>
          <NavLink to="/newsletter" onClick={closeMenu}>
            NEWSLETTER
          </NavLink>
        </li>
        */}
      </ul>
    </nav>
  );
}
