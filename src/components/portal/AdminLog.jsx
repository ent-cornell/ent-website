import { useState } from "react";
import { COLLECTIONS, SCHEMA } from "../../../portal-api/lib/schema.js";
import { api } from "./api";
import LoadStatus from "./LoadStatus";
import { usePortal } from "./PortalContext";
import { errorText, shortDate, useLoad } from "./useLoad";

const PAGE = 50;

// Every action the API and its scripts write. A try that may not have worked (a code, a switch
// of Google account) is named as a try: the log keeps its result, not this list.
const ACTIONS = {
  "auth.login": "Signed in with a password",
  "auth.google": "Signed in with Google",
  "auth.code": "Typed an invite code",
  "account.request": "Sent a note to the admins",
  "account.update": "Changed an account",
  "account.google": "Asked to switch to another Google account",
  "account.move": "Moved a profile to another account",
  "invite.create": "Made an invite link",
  "invite.revoke": "Turned off an invite link",
  "profile.create": "Added their profile",
  "profile.review": "Confirmed their profile",
  "record.create": "Added",
  "record.update": "Edited",
  "record.delete": "Deleted",
  "record.restore": "Restored",
  "record.refused": "Was refused a change to",
  "photo.upload": "Uploaded a photo",
  "admin.password": "Changed a password",
  "admin.settings": "Changed the announcement",
  "admin.export": "Downloaded an export",
  "admin.import": "Imported data",
  import: "Imported data",
  "brothers-page": "Imported the Brothers page",
};

const titleOf = (collection, item) => item[SCHEMA[collection]?.titleField] || item.id;

function DeletedRow({ collection, item, onRestored }) {
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const restore = async () => {
    setBusy(true);
    try {
      await api.post(`${collection}/${item.id}/restore`);
      onRestored(item.id);
    } catch (err) {
      setError(errorText(err));
      setBusy(false);
    }
  };

  const meta = [
    SCHEMA[collection]?.singular ?? collection,
    `Deleted ${shortDate(item.deletedAt)}`,
    item.updatedBy && `by ${item.updatedBy}`,
  ].filter(Boolean);

  return (
    <li className="portal-admin-item">
      <div className="portal-admin-head">
        <strong>{titleOf(collection, item)}</strong>
      </div>
      <p className="portal-admin-meta">{meta.join(" · ")}</p>
      <div className="portal-admin-actions">
        <button
          type="button"
          className="portal-button is-outline"
          disabled={busy}
          onClick={restore}
        >
          Restore
        </button>
      </div>
      <p className="portal-admin-error" role="alert">
        {error}
      </p>
    </li>
  );
}

export function AdminDeleted() {
  const { reload } = usePortal();
  const load = useLoad("admin/deleted");
  const items = load.value?.items ?? [];

  const restored = (id) => {
    load.set((value) => ({ items: value.items.filter(({ item }) => item.id !== id) }));
    reload();
  };

  return (
    <section aria-labelledby="admin-deleted">
      <h2 id="admin-deleted">Deleted</h2>
      <p className="portal-intro">
        Deleting hides a record from everyone. It stays here until someone restores it.
      </p>
      <LoadStatus load={load} />
      {load.value && (
        <>
          <ul className="portal-list">
            {items.map(({ collection, item }) => (
              <DeletedRow
                key={`${collection}:${item.id}`}
                collection={collection}
                item={item}
                onRestored={restored}
              />
            ))}
          </ul>
          {items.length === 0 && <p className="portal-empty">Nothing is deleted.</p>}
        </>
      )}
    </section>
  );
}

// Names for the record ids the log mentions, from what the portal has loaded.
function useRecordNames() {
  const { data } = usePortal();
  const names = new Map();
  for (const collection of COLLECTIONS) {
    for (const item of data[collection] ?? []) names.set(item.id, titleOf(collection, item));
  }
  return names;
}

const count = (ids, one, many) =>
  Array.isArray(ids) && ids.length > 0 && `${ids.length} ${ids.length === 1 ? one : many}`;

// The semester update's entry (people.semester): how many people it moved, and to what.
function semesterText(details) {
  const moves = [
    count(details?.alumni, "person to alumni", "people to alumni"),
    count(details?.active, "new member to active", "new members to active"),
  ].filter(Boolean);
  return `Moved ${moves.join(" and ")}`;
}

function AuditRow({ entry, names }) {
  const changed = entry.details?.changed;
  const semester = entry.action === "people.semester";
  // Record changes name the record; other actions say enough on their own.
  const record = entry.action.startsWith("record.") && SCHEMA[entry.collection];
  const what = [
    semester ? semesterText(entry.details) : (ACTIONS[entry.action] ?? entry.action),
    record && record.singular.toLowerCase(),
    record && entry.recordId && (names.get(entry.recordId) ?? entry.recordId),
  ]
    .filter(Boolean)
    .join(" ");
  return (
    <li>
      <time dateTime={entry.at}>{shortDate(entry.at, { time: true })}</time>
      <span className="portal-admin-who">
        {semester ? "Semester update" : entry.actor || "Someone"}
      </span>
      <span>
        {what}
        {Array.isArray(changed) && changed.length > 0 && (
          <span className="portal-admin-meta"> ({changed.join(", ")})</span>
        )}
      </span>
    </li>
  );
}

export function AdminAudit() {
  const load = useLoad(`admin/audit?limit=${PAGE}`);
  const names = useRecordNames();
  const [older, setOlder] = useState([]);
  const [done, setDone] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const first = load.value?.entries ?? [];
  const entries = [...first, ...older];

  const more = async () => {
    setBusy(true);
    setError("");
    try {
      const before = entries.at(-1).id;
      const { entries: next } = await api.get(`admin/audit?limit=${PAGE}&beforeId=${before}`);
      setOlder((current) => [...current, ...next]);
      if (next.length < PAGE) setDone(true);
    } catch (err) {
      setError(errorText(err));
    }
    setBusy(false);
  };

  return (
    <section aria-labelledby="admin-audit">
      <h2 id="admin-audit">Audit log</h2>
      <p className="portal-intro">
        Who changed what, newest first. It names the fields that changed, never their values.
      </p>
      <LoadStatus load={load} />
      {load.value && (
        <>
          <ol className="portal-admin-log">
            {entries.map((entry) => (
              <AuditRow key={entry.id} entry={entry} names={names} />
            ))}
          </ol>
          {entries.length === 0 && <p className="portal-empty">Nothing yet.</p>}
          <p className="portal-admin-error" role="alert">
            {error}
          </p>
          {first.length === PAGE && !done && (
            <button
              type="button"
              className="portal-button is-outline"
              disabled={busy}
              onClick={more}
            >
              Show older
            </button>
          )}
        </>
      )}
    </section>
  );
}
