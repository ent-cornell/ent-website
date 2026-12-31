import { useEffect } from "react";
import { Navigate } from "react-router-dom";
import { APPLICATION_FORM_URL } from "./applicationConfig";
import { RECRUITMENT_OPEN } from "./recruitmentEvents";

// Long enough for the visit to be counted (VisitCounter.jsx) before the form opens.
const LEAVE_AFTER_MS = 900;
const openForm = () => window.location.replace(APPLICATION_FORM_URL);

/**
 * /apply: a short address for posts and QR codes that opens the application form. The "Apply"
 * button goes through it too, so the statistics tell how many people went on to apply. `replace`
 * keeps it out of the history: Back from the form returns to the page before. While recruitment is
 * closed it opens /recruitment. Tests set `open` and `leave`.
 */
export default function Apply({ open = RECRUITMENT_OPEN, leave = openForm }) {
  useEffect(() => {
    if (!open) return undefined;
    const timer = setTimeout(leave, LEAVE_AFTER_MS);
    return () => clearTimeout(timer);
  }, [open, leave]);

  if (!open) return <Navigate to="/recruitment" replace />;
  return (
    <main className="not-found">
      <h1>Opening the application</h1>
      <p>
        If it doesn’t open, <a href={APPLICATION_FORM_URL}>go to the form</a>.
      </p>
    </main>
  );
}
