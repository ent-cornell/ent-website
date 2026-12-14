import { useState } from "react";
import { api, linkHref, photoUrl } from "./api";
import { usePortal } from "./PortalContext";
import VentureForm from "./VentureForm";
import VentureImage from "../VentureImage";
import { changedSinceApproval, isWaiting } from "./siteApproval";
import { errorText, shortDate } from "./useLoad";

const newestFirst = (a, b) => String(b.updatedAt ?? "").localeCompare(String(a.updatedAt ?? ""));

// One venture to check: its logo, who founded it, its link, when it last changed, and the
// buttons that approve it (siteApproved true, which also stamps a new approval time) or take it
// off (the approval and "Show on entcornell.com" both, so it doesn't come back as waiting).
function SiteRow({ venture, actions, onOpen }) {
  const { peopleById, reload } = usePortal();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const save = async (body) => {
    setBusy(true);
    setError("");
    try {
      await api.patch(`ventures/${venture.id}`, body, { version: venture.version });
      await reload();
    } catch (err) {
      setError(errorText(err));
      if (err.code === "version_conflict") await reload();
    } finally {
      setBusy(false);
    }
  };

  const founders = (venture.founderIds ?? [])
    .map((id) => peopleById.get(id)?.name)
    .filter(Boolean)
    .concat(venture.otherFounders ? [venture.otherFounders] : []);
  const website = linkHref(venture.website);
  const logo = photoUrl(venture.logo);
  const meta = [
    founders.length ? `Founded by ${founders.join(", ")}` : "No founders listed",
    venture.siteApprovedAt && `Approved ${shortDate(venture.siteApprovedAt)}`,
    venture.updatedAt &&
      `Changed ${shortDate(venture.updatedAt)}${venture.updatedBy ? ` by ${venture.updatedBy}` : ""}`,
  ].filter(Boolean);

  return (
    <li className="portal-admin-item">
      <div className="portal-admin-head">
        <VentureImage className="portal-admin-logo" src={logo} alt={`${venture.name} logo`} />
        <strong>{venture.name}</strong>
      </div>
      {venture.tagline && <p className="portal-admin-meta">{venture.tagline}</p>}
      <p className="portal-admin-meta">
        {meta.join(" · ")}
        {website && (
          <>
            {" · "}
            <a href={website} target="_blank" rel="noopener noreferrer">
              {website}
            </a>
          </>
        )}
      </p>
      <div className="portal-admin-actions">
        {actions.map(({ label, body, outline }) => (
          <button
            key={label}
            type="button"
            className={`portal-button${outline ? " is-outline" : ""}`}
            aria-label={`${label}: ${venture.name}`}
            disabled={busy}
            onClick={() => save(body)}
          >
            {label}
          </button>
        ))}
        <button
          type="button"
          className="portal-button is-outline"
          aria-label={`Open ${venture.name}`}
          onClick={() => onOpen(venture.id)}
        >
          Open
        </button>
      </div>
      <p className="portal-admin-error" role="alert">
        {error}
      </p>
    </li>
  );
}

const APPROVE = [{ label: "Approve", body: { siteApproved: true } }];
const RECHECK = [
  { label: "Looks fine", body: { siteApproved: true } },
  { label: "Take off", body: { siteApproved: false, showOnSite: false }, outline: true },
];

/** The ventures waiting for an admin before they show on entcornell.com, and those changed since. */
export default function AdminSite() {
  const { data } = usePortal();
  // The id of the venture open in the form. The venture itself comes from the latest data.
  const [openId, setOpenId] = useState(null);
  const waiting = data.ventures.filter(isWaiting).sort(newestFirst);
  const changed = data.ventures.filter(changedSinceApproval).sort(newestFirst);
  const open = openId ? data.ventures.find((venture) => venture.id === openId) : null;

  return (
    <section aria-labelledby="admin-site">
      <h2 id="admin-site">entcornell.com</h2>
      <p className="portal-intro">
        A venture shows on the public Student Ventures page once its founders tick "Show on
        entcornell.com" and an admin approves it. A change to its name, founders or logo sends it
        back here. Check the name, the logo, the founders and the website before approving. Take off
        unticks "Show on entcornell.com" too: its founders tick it again to ask once more.
      </p>

      <h3 className="portal-admin-subtitle">Waiting ({waiting.length})</h3>
      {waiting.length > 0 ? (
        <ul className="portal-list" aria-label="Waiting for approval">
          {waiting.map((venture) => (
            <SiteRow key={venture.id} venture={venture} actions={APPROVE} onOpen={setOpenId} />
          ))}
        </ul>
      ) : (
        <p className="portal-empty">No venture is waiting.</p>
      )}

      <h3 className="portal-admin-subtitle">Changed since approval ({changed.length})</h3>
      {changed.length > 0 ? (
        <ul className="portal-list" aria-label="Changed since approval">
          {changed.map((venture) => (
            <SiteRow key={venture.id} venture={venture} actions={RECHECK} onOpen={setOpenId} />
          ))}
        </ul>
      ) : (
        <p className="portal-empty">No approved venture has changed since.</p>
      )}

      {open && (
        <VentureForm
          key={open.id}
          venture={open}
          onClose={() => setOpenId(null)}
          onDeleted={() => setOpenId(null)}
        />
      )}
    </section>
  );
}
