// App.jsx
import React, { Suspense, lazy, useLayoutEffect, useRef } from "react";
import {
  BrowserRouter,
  Routes,
  Route,
  Outlet,
  Navigate,
  Link,
  useLocation,
} from "react-router-dom";

import Newsletter from "./components/Newsletter";
import Brothers from "./components/Brothers";
import Recruitment from "./components/Recruitment";
import SBC from "./components/SBC";
import NewsletterPage from "./components/NewsletterPage";
import NavBar from "./components/NavBar";
import Footer from "./components/Footer";
import About from "./components/About";
import Values from "./components/Values";
import EventPopUp from "./components/EventPopUp";
import FoundersHome from "./components/founders/FoundersHome";
import "./index.css";

// A brother's own page, opened from their card on /brothers: its own download.
const BrotherProfile = lazy(() => import("./components/BrotherProfile"));
// Few visitors open the privacy page, so it is its own download too.
const Privacy = lazy(() => import("./components/Privacy"));
// Its own download, with the venture options it shares with the portal.
const StudentVentures = lazy(() => import("./components/StudentVentures"));
// The portal's gate is its own download: most visitors never open it.
const Portal = lazy(() => import("./components/portal/Portal"));
// Only downloaded after signing in to the portal: they carry the alumni data.
const PortalDirectory = lazy(() => import("./components/portal/Directory"));
const PortalConnections = lazy(() => import("./components/portal/Connections"));
const PortalHistory = lazy(() => import("./components/portal/History"));
const PortalProfile = lazy(() => import("./components/portal/Profile"));
const PortalAccount = lazy(() => import("./components/portal/Account"));
const PortalVentures = lazy(() => import("./components/portal/Ventures"));
const PortalProfessionals = lazy(() => import("./components/portal/Professionals"));
const PortalLineage = lazy(() => import("./components/portal/Lineage"));
const PortalMatch = lazy(() => import("./components/portal/Match"));
const PortalResources = lazy(() => import("./components/portal/Resources"));
const PortalAdmin = lazy(() => import("./components/portal/Admin"));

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

// Any address no route knows: an old or mistyped link. In the portal it stays in the frame.
function NotFound({ portal = false }) {
  // The portal's frame already has a <main>.
  const Box = portal ? "div" : "main";
  return (
    <Box className={portal ? "not-found is-portal" : "not-found"}>
      <h1>Page not found</h1>
      <p>This page doesn't exist or has moved.</p>
      <p className="not-found-links">
        {portal ? (
          <Link to="/portal">Member Directory</Link>
        ) : (
          <>
            <Link to="/">Home</Link>
            <Link to="/studentVentures">Student Ventures</Link>
          </>
        )}
      </p>
    </Box>
  );
}

// The shell fills the window, so the footer of a short page sits at the bottom. One Suspense for
// every page that loads on demand: a link to one runs as a transition, so the page on screen
// stays until the next one is ready, and only a first load shows the empty fallback.
function Layout() {
  return (
    <div className="site-shell">
      <ScrollToTop />
      <NavBar />
      <div className="site-page">
        <Suspense fallback={null}>
          <Outlet /> {/* child pages render here */}
        </Suspense>
      </div>
      <Footer />
      <EventPopUp />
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
          <Route path="/newsletter" element={<Newsletter />} />
          <Route path="/newsletter/:id" element={<NewsletterPage />} />
          <Route path="/brothers" element={<Brothers />} />
          <Route path="/brothers/:slug" element={<BrotherProfile />} />
          <Route path="/members" element={<Navigate to="/brothers" replace />} />
          <Route path="/recruitment" element={<Recruitment />} />
          <Route path="/studentVentures" element={<StudentVentures />} />
          <Route path="/about" element={<About />} />
          <Route path="/SBC" element={<SBC />} />
          <Route path="/Values" element={<Values />} />
          <Route path="/privacy" element={<Privacy />} />
          <Route path="/portal" element={<Portal />}>
            <Route index element={<PortalDirectory />} />
            <Route path="/portal/profile" element={<PortalProfile />} />
            <Route path="/portal/ventures" element={<PortalVentures />} />
            <Route path="/portal/professionals" element={<PortalProfessionals />} />
            <Route path="/portal/lineage" element={<PortalLineage />} />
            <Route path="/portal/match" element={<PortalMatch />} />
            <Route path="/portal/resources" element={<PortalResources />} />
            <Route path="/portal/connections" element={<PortalConnections />} />
            <Route path="/portal/history" element={<PortalHistory />} />
            <Route path="/portal/account" element={<PortalAccount />} />
            <Route path="/portal/admin" element={<PortalAdmin />} />
            {/* Invite links from the API land here; the portal takes the invite out first. */}
            <Route path="/portal/join" element={<Navigate to="/portal" replace />} />
            <Route path="/portal/*" element={<NotFound portal />} />
          </Route>
          <Route path="*" element={<NotFound />} />
        </Route>
      </Routes>
    </BrowserRouter>
  );
}
