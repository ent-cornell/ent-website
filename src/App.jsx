// App.jsx
import React, { Suspense, lazy, useEffect, useLayoutEffect, useRef } from "react";
import {
  BrowserRouter,
  Routes,
  Route,
  Outlet,
  Navigate,
  Link,
  useLocation,
} from "react-router-dom";

import Brothers from "./components/Brothers";
import Recruitment from "./components/Recruitment";
import NavBar from "./components/NavBar";
import Footer from "./components/Footer";
import About from "./components/About";
import EventPopUp from "./components/EventPopUp";
import Apply from "./components/Apply";
import VisitCounter from "./components/VisitCounter";
import FoundersHome from "./components/founders/FoundersHome";
import { PAGE_META, tabTitle } from "./pageMeta";
import { portalAddress } from "./portalAddress";
import "./index.css";

// A brother's own page, opened from their card on /brothers: its own download.
const BrotherProfile = lazy(() => import("./components/BrotherProfile"));
const Contact = lazy(() => import("./components/Contact"));
// Few visitors open the privacy page, so it is its own download too.
const Privacy = lazy(() => import("./components/Privacy"));
// Its own download too.
const StudentVentures = lazy(() => import("./components/StudentVentures"));
// A new page starts at the top, as after a full load, unless the link names a spot (#id). A
// layout effect runs before the pages' own effects, so a page that scrolls somewhere itself,
// such as /recruitment opened from the event popup, still gets there.
function ScrollToTop() {
  const { pathname, hash } = useLocation();
  const shown = useRef(null);
  useLayoutEffect(() => {
    if (shown.current === pathname) return;
    shown.current = pathname;
    if (!hash) window.scrollTo(0, 0);
  }, [pathname, hash]);
  return null;
}

// The tab names the page. A brother's page puts their name instead (BrotherProfile.jsx).
function PageTitle() {
  const { pathname } = useLocation();
  useEffect(() => {
    // Like the routes, whatever the letter case.
    const path = pathname.replace(/\/+$/, "").toLowerCase();
    const page = Object.keys(PAGE_META).find((key) => key.toLowerCase() === path);
    document.title = tabTitle(PAGE_META[page]?.title);
  }, [pathname]);
  return null;
}

// The member portal has its own address. vercel.json redirects a visit to /portal; this covers a
// link opened inside the site.
function ToPortal() {
  const { pathname, search, hash } = useLocation();
  useEffect(() => {
    window.location.replace(portalAddress({ pathname, search, hash }));
  }, [pathname, search, hash]);
  return null;
}

// Any address no route knows: an old or mistyped link.
function NotFound() {
  return (
    <main className="not-found">
      <h1>Page not found</h1>
      <p>This page doesn't exist or has moved.</p>
      <p className="not-found-links">
        <Link to="/">Home</Link>
        <Link to="/studentVentures">Student Ventures</Link>
      </p>
    </main>
  );
}

// The shell fills the window, so the footer of a short page sits at the bottom. One Suspense for
// every page that loads on demand: a link to one runs as a transition, so the page on screen
// stays until the next one is ready, and only a first load shows the empty fallback.
function Layout() {
  return (
    <div className="site-shell">
      <ScrollToTop />
      <PageTitle />
      <NavBar />
      <div className="site-page">
        <Suspense fallback={null}>
          <Outlet /> {/* child pages render here */}
        </Suspense>
      </div>
      <Footer />
      <EventPopUp />
      <VisitCounter />
    </div>
  );
}

export default function App() {
  return (
    <BrowserRouter>
      <Routes>
        {/* Every page shares the same NavBar and Footer. */}
        <Route element={<Layout />}>
          <Route path="/" element={<FoundersHome />} />
          {/* The redesign was previewed at /new; old links land on the home. */}
          <Route path="/new" element={<Navigate to="/" replace />} />
          {/* Pages that no longer exist; old links land somewhere useful. */}
          <Route path="/newsletter" element={<Navigate to="/" replace />} />
          <Route path="/newsletter/:id" element={<Navigate to="/" replace />} />
          <Route path="/brothers" element={<Brothers />} />
          <Route path="/brothers/:slug" element={<BrotherProfile />} />
          <Route path="/members" element={<Navigate to="/brothers" replace />} />
          <Route path="/recruitment" element={<Recruitment />} />
          <Route path="/apply" element={<Apply />} />
          <Route path="/studentVentures" element={<StudentVentures />} />
          <Route path="/about" element={<About />} />
          <Route path="/contact" element={<Contact />} />
          <Route path="/Values" element={<Navigate to="/about" replace />} />
          <Route path="/privacy" element={<Privacy />} />
          <Route path="/portal/*" element={<ToPortal />} />
          <Route path="*" element={<NotFound />} />
        </Route>
      </Routes>
    </BrowserRouter>
  );
}
