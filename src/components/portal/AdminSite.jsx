import { useState } from "react";
import { api, linkHref, photoUrl } from "./api";
import { usePortal } from "./PortalContext";
import VentureForm from "./VentureForm";
import VentureImage from "../../shared/VentureImage";
import { canShowPerson, changedSinceCheck, isNewOnSite } from "./siteApproval";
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

// The buttons that mark a record checked (siteApproved true, which stamps the time of the check)
// or take it off entcornell.com (the check and "Show on entcornell.com" both, so it only comes
// back when its founders or the member turn it on again), and the one that opens it.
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

// When an admin last checked it and when it last changed, and by whom.
const checkMeta = (record) =>
  [
    record.siteApprovedAt && `Checked ${shortDate(record.siteApprovedAt)}`,
    record.updatedAt &&
      `Changed ${shortDate(record.updatedAt)}${record.updatedBy ? ` by ${record.updatedBy}` : ""}`,
  ].filter(Boolean);

// One venture to look at: its logo, who founded it, its link and when it last changed.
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
    ...checkMeta(venture),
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

// One brother's card to look at: their photo, name, class and role, what the card shows, and
// when it last changed. Open shows their profile, where the e-board role is set.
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
  // The card's free text, so an admin sees what the page shows.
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
      <p className="portal-admin-meta">{checkMeta(person).join(" · ")}</p>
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

const ACTIONS = [
  { label: "Looks fine", body: { siteApproved: true } },
  { label: "Take off", body: { siteApproved: false, showOnSite: false }, outline: true },
];

// One list to look at, or a line saying it is empty.
function LookList({ label, items, empty, renderRow }) {
  if (items.length === 0) return <p className="portal-empty">{empty}</p>;
  return (
    <ul className="portal-list" aria-label={label}>
      {items.map(renderRow)}
    </ul>
  );
}

// The two lists of one kind of record (`kind`: "Ventures" or "Brothers"): those new on
// entcornell.com, which no admin has checked yet, and those changed since an admin checked them.
// `none` says when a list is empty, and `renderRow` draws one record with its buttons.
function LookLists({ kind, records, intro, none, renderRow }) {
  const fresh = records.filter(isNewOnSite).sort(newestFirst);
  const changed = records.filter(changedSinceCheck).sort(newestFirst);
  const freshLabel = `${kind} new on entcornell.com`;
  const changedLabel = `${kind} changed since an admin checked`;
  return (
    <>
      <h3 className="portal-admin-subtitle">{`${freshLabel} (${fresh.length})`}</h3>
      {intro}
      <LookList label={freshLabel} items={fresh} empty={none.fresh} renderRow={renderRow} />
      <h3 className="portal-admin-subtitle">{`${changedLabel} (${changed.length})`}</h3>
      <LookList label={changedLabel} items={changed} empty={none.changed} renderRow={renderRow} />
    </>
  );
}

/**
 * What is on entcornell.com for an admin to look at, after it went live: the ventures and the
 * brothers' cards new there, and those changed since an admin checked them.
 */
export default function AdminSite() {
  const { data } = usePortal();
  // The id of the venture open in the form. The venture itself comes from the latest data.
  const [openId, setOpenId] = useState(null);
  const open = openId ? data.ventures.find((venture) => venture.id === openId) : null;

  return (
    <section aria-labelledby="admin-site">
      <h2 id="admin-site">entcornell.com</h2>
      <p className="portal-intro">
        A venture shows on the public Student Ventures page as soon as its founders tick "Show on
        entcornell.com", and a brother's card shows on the Brothers page as soon as they turn on
        "Show my profile on entcornell.com". Their changes go live right away too. Look here at what
        is new or changed since an admin last checked it. Looks fine marks it checked, Open lets you
        edit it, and Take off removes it from entcornell.com until its founders or the brother turn
        it on again.
      </p>

      <LookLists
        kind="Ventures"
        records={data.ventures}
        none={{
          fresh: "No venture is new on entcornell.com.",
          changed: "No venture has changed since an admin checked it.",
        }}
        renderRow={(venture) => (
          <SiteRow key={venture.id} venture={venture} actions={ACTIONS} onOpen={setOpenId} />
        )}
      />

      <LookLists
        kind="Brothers"
        records={data.people.filter(canShowPerson)}
        intro={
          <p className="portal-intro">
            Check a brother's photo, name and what the card says. Set an e-board role and its order
            from Open.
          </p>
        }
        none={{
          fresh: "No brother's card is new on entcornell.com.",
          changed: "No brother's card has changed since an admin checked it.",
        }}
        renderRow={(person) => <PersonRow key={person.id} person={person} actions={ACTIONS} />}
      />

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
