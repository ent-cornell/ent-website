// App.jsx
import React, { lazy } from "react";
import { BrowserRouter, Routes, Route, Outlet, Navigate } from "react-router-dom";

import Newsletter from "./components/Newsletter";
import Brothers from "./components/Brothers";
import Recruitment from "./components/Recruitment";
import StudentVentures from "./components/StudentVentures";
import SBC from "./components/SBC";
import NewsletterPage from "./components/NewsletterPage";
import NavBar from "./components/NavBar";
import Footer from "./components/Footer";
import About from "./components/About";
import Values from "./components/Values";
import EventPopUp from "./components/EventPopUp";
import FoundersHome from "./components/founders/FoundersHome";
import Portal from "./components/portal/Portal";
import "./index.css";

// Only downloaded after signing in to the portal: they carry the alumni data.
const PortalDirectory = lazy(() => import("./components/portal/Directory"));
const PortalConnections = lazy(() => import("./components/portal/Connections"));
const PortalHistory = lazy(() => import("./components/portal/History"));
const PortalAccount = lazy(() => import("./components/portal/Account"));

function Layout() {
  return (
    <>
      <NavBar />
      <Outlet /> {/* child pages render here */}
      <Footer />
      <EventPopUp />
    </>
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
          <Route path="/members" element={<Navigate to="/brothers" replace />} />
          <Route path="/recruitment" element={<Recruitment />} />
          <Route path="/studentVentures" element={<StudentVentures />} />
          <Route path="/about" element={<About />} />
          <Route path="/SBC" element={<SBC />} />
          <Route path="/Values" element={<Values />} />
          <Route path="/portal" element={<Portal />}>
            <Route index element={<PortalDirectory />} />
            <Route path="/portal/connections" element={<PortalConnections />} />
            <Route path="/portal/history" element={<PortalHistory />} />
            <Route path="/portal/account" element={<PortalAccount />} />
          </Route>
        </Route>
      </Routes>
    </BrowserRouter>
  );
}
