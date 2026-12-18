import React, { useState, useEffect, useId, useRef } from "react";
import { Link, NavLink, useLocation } from "react-router-dom";
import "./NavBar.css";

export default function Navbar() {
  const [menuOpen, setMenuOpen] = useState(false);
  const { pathname } = useLocation();
  const [pastSpotlight, setPastSpotlight] = useState(false);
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
