import { useState } from "react";
import { api, linkHref, photoUrl } from "./api";
import { usePortal } from "./PortalContext";
import VentureForm from "./VentureForm";
import VentureImage from "../VentureImage";
import { canShowPerson, changedSinceApproval, isWaiting } from "./siteApproval";
import { errorText, shortDate } from "./useLoad";

const newestFirst = (a, b) => String(b.updatedAt ?? "").localeCompare(String(a.updatedAt ?? ""));

// Saves an admin's choice for one record, then reloads the portal's data.
function useSiteSave(collection, record) {
  const { reload } = usePortal();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const save = async (body) => {
    setBusy(true);
    setError("");
    try {
      await api.patch(`${collection}/${record.id}`, body, { version: record.version });
      await reload();
    } catch (err) {
      setError(errorText(err));
      if (err.code === "version_conflict") await reload();
    } finally {
      setBusy(false);
    }
  };
  return { error, busy, save };
}

// The buttons that approve a record (siteApproved true, which also stamps a new approval time)
// or take it off (the approval and "Show on entcornell.com" both, so it doesn't come back as
// waiting), and the one that opens it.
function SiteActions({ name, actions, busy, save, onOpen }) {
  return (
    <div className="portal-admin-actions">
      {actions.map(({ label, body, outline }) => (
        <button
          key={label}
          type="button"
          className={`portal-button${outline ? " is-outline" : ""}`}
          aria-label={`${label}: ${name}`}
          disabled={busy}
          onClick={() => save(body)}
        >
          {label}
        </button>
      ))}
      <button
        type="button"
        className="portal-button is-outline"
        aria-label={`Open ${name}`}
        onClick={onOpen}
      >
        Open
      </button>
    </div>
  );
}

// When it was approved and when it last changed, and by whom.
const approvalMeta = (record) =>
  [
    record.siteApprovedAt && `Approved ${shortDate(record.siteApprovedAt)}`,
    record.updatedAt &&
      `Changed ${shortDate(record.updatedAt)}${record.updatedBy ? ` by ${record.updatedBy}` : ""}`,
  ].filter(Boolean);

// One venture to check: its logo, who founded it, its link and when it last changed.
function SiteRow({ venture, actions, onOpen }) {
  const { peopleById } = usePortal();
  const { error, busy, save } = useSiteSave("ventures", venture);

  const founders = (venture.founderIds ?? [])
    .map((id) => peopleById.get(id)?.name)
    .filter(Boolean)
    .concat(venture.otherFounders ? [venture.otherFounders] : []);
  const website = linkHref(venture.website);
  const logo = photoUrl(venture.logo);
  const meta = [
    founders.length ? `Founded by ${founders.join(", ")}` : "No founders listed",
    ...approvalMeta(venture),
  ];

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
      <SiteActions
        name={venture.name}
        actions={actions}
        busy={busy}
        save={save}
        onOpen={() => onOpen(venture.id)}
      />
      <p className="portal-admin-error" role="alert">
        {error}
      </p>
    </li>
  );
}

// One brother's card to check: their photo, name, class and role, what the card shows, and when
// it last changed. Open shows their profile, where the e-board role is set.
function PersonRow({ person, actions }) {
  const { openPerson } = usePortal();
  const { error, busy, save } = useSiteSave("people", person);
  const photo = photoUrl(person.photo);
  const about = [
    person.siteRole,
    person.pledgeClass && `${person.pledgeClass} class`,
    person.gradYear && `Class of ${person.gradYear}`,
    person.showEmailOnSite ? `Shows ${person.email ?? "no email"}` : "Email not shown",
  ].filter(Boolean);
  // The card's free text, so an admin sees what they approve.
  const card = [
    ["Majors", person.majors],
    ["Minors", person.minors],
    ["Involvement", person.involvement],
    ["Hobbies", person.hobbies],
  ].filter(([, value]) => value);
  return (
    <li className="portal-admin-item">
      <div className="portal-admin-head">
        {photo && (
          <img
            className="portal-admin-headshot"
            src={photo}
            alt={`${person.name} as the card crops it`}
            style={{ objectPosition: `center ${person.photoFocus ?? 50}%` }}
          />
        )}
        <strong>{person.name}</strong>
      </div>
      <p className="portal-admin-meta">{about.join(" · ")}</p>
      {card.map(([label, value]) => (
        <p key={label} className="portal-admin-meta">
          {`${label}: ${value}`}
        </p>
      ))}
      <p className="portal-admin-meta">{approvalMeta(person).join(" · ")}</p>
      <SiteActions
        name={person.name}
        actions={actions}
        busy={busy}
        save={save}
        onOpen={() => openPerson(person.id)}
      />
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

// The people the Brothers page could list, waiting or changed since approval.
function PeopleSection({ people }) {
  const shown = people.filter(canShowPerson);
  const waiting = shown.filter(isWaiting).sort(newestFirst);
  const changed = shown.filter(changedSinceApproval).sort(newestFirst);
  return (
    <>
      <h3 className="portal-admin-subtitle">Brothers waiting ({waiting.length})</h3>
      <p className="portal-intro">
        A brother's card shows on the public Brothers page once they turn on "Show my profile on
        entcornell.com" on their Account page and an admin approves it. A new name, pledge class or
        photo, or turning the email on, sends it back here. Their other changes go live at once and
        show under "Brothers changed since approval". Check the photo, the name and what the card
        says before approving. Set an e-board role and its order from Open.
      </p>
      {waiting.length > 0 ? (
        <ul className="portal-list" aria-label="Brothers waiting for approval">
          {waiting.map((person) => (
            <PersonRow key={person.id} person={person} actions={APPROVE} />
          ))}
        </ul>
      ) : (
        <p className="portal-empty">No brother is waiting.</p>
      )}

      <h3 className="portal-admin-subtitle">Brothers changed since approval ({changed.length})</h3>
      {changed.length > 0 ? (
        <ul className="portal-list" aria-label="Brothers changed since approval">
          {changed.map((person) => (
            <PersonRow key={person.id} person={person} actions={RECHECK} />
          ))}
        </ul>
      ) : (
        <p className="portal-empty">No approved brother has changed since.</p>
      )}
    </>
  );
}

/**
 * The ventures and brothers waiting for an admin before they show on entcornell.com, and those
 * changed since.
 */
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

      <h3 className="portal-admin-subtitle">Ventures waiting ({waiting.length})</h3>
      {waiting.length > 0 ? (
        <ul className="portal-list" aria-label="Ventures waiting for approval">
          {waiting.map((venture) => (
            <SiteRow key={venture.id} venture={venture} actions={APPROVE} onOpen={setOpenId} />
          ))}
        </ul>
      ) : (
        <p className="portal-empty">No venture is waiting.</p>
      )}

      <h3 className="portal-admin-subtitle">Ventures changed since approval ({changed.length})</h3>
      {changed.length > 0 ? (
        <ul className="portal-list" aria-label="Ventures changed since approval">
          {changed.map((venture) => (
            <SiteRow key={venture.id} venture={venture} actions={RECHECK} onOpen={setOpenId} />
          ))}
        </ul>
      ) : (
        <p className="portal-empty">No approved venture has changed since.</p>
      )}

      <PeopleSection people={data.people} />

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
