import { useState } from "react";
import { useSearchParams } from "react-router-dom";
import { LIMITS } from "../../../portal-api/lib/schema.js";
import { api } from "./api";
import AdminAccounts from "./AdminAccounts";
import AdminClasses from "./AdminClasses";
import AdminInvites from "./AdminInvites";
import { AdminAudit, AdminDeleted } from "./AdminLog";
import AdminSite from "./AdminSite";
import PageTitle from "./PageTitle";
import PasswordInput from "./PasswordInput";
import { usePortal } from "./PortalContext";
import { toLookAtCount } from "./siteApproval";
import { errorText } from "./useLoad";
import "./Admin.css";

const SECTIONS = [
  { id: "accounts", label: "Accounts", Page: AdminAccounts },
  { id: "site", label: "entcornell.com", Page: AdminSite },
  { id: "invites", label: "Invites", Page: AdminInvites },
  { id: "classes", label: "Pledge classes", Page: AdminClasses },
  { id: "passwords", label: "Passwords", Page: Passwords },
  { id: "deleted", label: "Deleted", Page: AdminDeleted },
  { id: "audit", label: "Audit log", Page: AdminAudit },
  { id: "export", label: "Export", Page: Export },
];

// Changing a password signs everyone out. This browser gets a fresh session from the API.
function Passwords() {
  const [kind, setKind] = useState("brother");
  const [password, setPassword] = useState("");
  const [again, setAgain] = useState("");
  const [shownNew, setShownNew] = useState(false);
  const [shownAgain, setShownAgain] = useState(false);
  const [status, setStatus] = useState("");
  // What went wrong shows in red, apart from the plain status a change leaves.
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const submit = async (e) => {
    e.preventDefault();
    setError("");
    if (password !== again) {
      setError("The two passwords don't match.");
      return;
    }
    setBusy(true);
    try {
      await api.post("admin/password", { kind, password });
      setPassword("");
      setAgain("");
      setShownNew(false);
      setShownAgain(false);
      setStatus(
        kind === "brother"
          ? "Changed. Share the new brother password with the chapter."
          : "Changed. Keep the new admin password with the other admins.",
      );
    } catch (caught) {
      setError(errorText(caught));
    }
    setBusy(false);
  };

  return (
    <section aria-labelledby="admin-passwords">
      <h2 id="admin-passwords">Passwords</h2>
      <p className="portal-intro">
        The brother password lets anyone read the portal. The admin password opens this page.
        Changing either one signs everyone out, except you here.
      </p>
      <form className="portal-admin-form" onSubmit={submit}>
        <label className="portal-field">
          Which password
          <select value={kind} onChange={(e) => setKind(e.target.value)}>
            <option value="brother">Brother password</option>
            <option value="admin">Admin password</option>
          </select>
        </label>
        <PasswordInput
          label="New password"
          shown={shownNew}
          onShownChange={setShownNew}
          autoComplete="new-password"
          required
          minLength={LIMITS.minPasswordLength}
          value={password}
          onChange={(e) => {
            setPassword(e.target.value);
            setStatus("");
            setError("");
          }}
        />
        <PasswordInput
          label="Type it again"
          shown={shownAgain}
          onShownChange={setShownAgain}
          autoComplete="new-password"
          required
          value={again}
          aria-invalid={Boolean(error)}
          onChange={(e) => {
            setAgain(e.target.value);
            setStatus("");
            setError("");
          }}
        />
        <p className="portal-hint">At least {LIMITS.minPasswordLength} characters.</p>
        <p className="portal-admin-error" role="alert">
          {error}
        </p>
        <output className="portal-admin-status">{status}</output>
        <div>
          <button type="submit" className="portal-button" disabled={busy}>
            Change password
          </button>
        </div>
      </form>
    </section>
  );
}

// Saves the API's export as a file in the browser. Nothing is kept on the page.
function Export() {
  const [status, setStatus] = useState("");
  const [busy, setBusy] = useState(false);

  const download = async () => {
    setBusy(true);
    setStatus("");
    try {
      const data = await api.get("admin/export");
      const day = String(data.exportedAt ?? new Date().toISOString()).slice(0, 10);
      const file = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
      const url = URL.createObjectURL(file);
      const link = document.createElement("a");
      link.href = url;
      link.download = `ent-portal-${day}.json`;
      document.body.append(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      setStatus(`Saved ent-portal-${day}.json.`);
    } catch (error) {
      setStatus(errorText(error));
    }
    setBusy(false);
  };

  return (
    <section aria-labelledby="admin-export">
      <h2 id="admin-export">Export</h2>
      <p className="portal-intro">
        Every record, deleted ones included, as one JSON file. Take one before an import and at the
        start of each semester. The file holds member data, so keep it private and never put it in
        the repo.
      </p>
      {/* Spaced from the text above, which has no margin of its own. */}
      <div className="portal-admin-export">
        <output className="portal-admin-status">{status}</output>
        <button type="button" className="portal-button" disabled={busy} onClick={download}>
          Download export
        </button>
      </div>
    </section>
  );
}

export default function Admin() {
  const { data } = usePortal();
  // The open section lives in the address, so a reload stays on it.
  const [params, setParams] = useSearchParams();
  // The ventures and brothers' cards on entcornell.com new there or changed since an admin
  // checked them, counted on their section.
  const toLook = toLookAtCount(data);
  const current = SECTIONS.find((s) => s.id === params.get("section")) ?? SECTIONS[0];
  const { Page } = current;

  return (
    <>
      <PageTitle>Admin</PageTitle>
      <p className="portal-intro">
        Accounts, the ventures and brothers on entcornell.com, invites, pledge classes and the
        portal's settings.
      </p>
      <div className="portal-bar portal-admin-sections">
        <fieldset className="portal-choices">
          <legend>Show</legend>
          {SECTIONS.map((section) => (
            <button
              key={section.id}
              type="button"
              aria-pressed={section === current}
              onClick={() => setParams({ section: section.id }, { replace: true })}
            >
              {section.label}
              {section.id === "site" && toLook > 0 && ` (${toLook})`}
            </button>
          ))}
        </fieldset>
      </div>
      <div className="portal-admin-page">
        <Page />
      </div>
    </>
  );
}
