import { useId, useState } from "react";
import { api } from "./api";
import { usePortal } from "./PortalContext";
import { personSiteStatus } from "./siteApproval";
import { errorText } from "./useLoad";

const STATUS_TEXT = {
  shown: "On entcornell.com/brothers.",
  held: "Approved, but not shown while hidden or alumni.",
  waiting: "Waiting for approval to show on entcornell.com/brothers.",
  off: "Not on entcornell.com: the member hasn't turned their card on.",
};

/**
 * An admin's controls for a person's card on entcornell.com/brothers, in the person dialog: the
 * e-board role it shows (siteRole) and where it comes in the e-board (siteRoleOrder), the note
 * the card shows (siteNote) and where it comes in its pledge class (siteOrder), with the card's
 * status. Renders nothing for anyone but admins.
 */
export default function AdminSiteRole({ id }) {
  const { isAdmin, peopleById, reload } = usePortal();
  const person = peopleById.get(id);
  const [role, setRole] = useState(person?.siteRole ?? "");
  const [order, setOrder] = useState(
    person?.siteRoleOrder == null ? "" : String(person.siteRoleOrder),
  );
  const [note, setNote] = useState(person?.siteNote ?? "");
  const [place, setPlace] = useState(person?.siteOrder == null ? "" : String(person.siteOrder));
  const [error, setError] = useState("");
  const [saved, setSaved] = useState("");
  const [busy, setBusy] = useState(false);
  const key = useId();
  if (!isAdmin || !person) return null;

  const body = {};
  if (role.trim() !== (person.siteRole ?? "")) body.siteRole = role.trim();
  const orderValue = order.trim() === "" ? null : Number(order);
  if (orderValue !== (person.siteRoleOrder ?? null)) body.siteRoleOrder = orderValue;
  if (note.trim() !== (person.siteNote ?? "")) body.siteNote = note.trim();
  const placeValue = place.trim() === "" ? null : Number(place);
  if (placeValue !== (person.siteOrder ?? null)) body.siteOrder = placeValue;
  const changed = Object.keys(body).length > 0;

  const save = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError("");
    setSaved("");
    try {
      await api.patch(`people/${id}`, body, { version: person.version });
      await reload();
      setSaved("Saved.");
    } catch (err) {
      setError(errorText(err));
      if (err.code === "version_conflict") await reload();
    } finally {
      setBusy(false);
    }
  };

  return (
    <form className="portal-site-role" aria-labelledby={`${key}-heading`} onSubmit={save}>
      <h3 id={`${key}-heading`}>entcornell.com</h3>
      <p className="portal-site-what">{STATUS_TEXT[personSiteStatus(person)]}</p>
      <div className="portal-field">
        <label htmlFor={`${key}-role`}>E-board role</label>
        <input
          id={`${key}-role`}
          type="text"
          maxLength={60}
          value={role}
          aria-describedby={`${key}-role-hint`}
          onChange={(e) => setRole(e.target.value)}
        />
        <small id={`${key}-role-hint`}>
          Puts their card in the Executive Board on the Brothers page, such as President. Leave it
          empty for none.
        </small>
      </div>
      <div className="portal-field">
        <label htmlFor={`${key}-order`}>E-board order</label>
        <input
          id={`${key}-order`}
          type="number"
          inputMode="numeric"
          min={0}
          max={999}
          value={order}
          aria-describedby={`${key}-order-hint`}
          onChange={(e) => setOrder(e.target.value)}
        />
        <small id={`${key}-order-hint`}>Lower numbers come first.</small>
      </div>
      <div className="portal-field">
        <label htmlFor={`${key}-note`}>Card note</label>
        <input
          id={`${key}-note`}
          type="text"
          maxLength={60}
          value={note}
          aria-describedby={`${key}-note-hint`}
          onChange={(e) => setNote(e.target.value)}
        />
        <small id={`${key}-note-hint`}>
          A short line above the name, such as Currently Away. Leave it empty for none.
        </small>
      </div>
      <div className="portal-field">
        <label htmlFor={`${key}-place`}>Order in pledge class</label>
        <input
          id={`${key}-place`}
          type="number"
          inputMode="numeric"
          min={0}
          max={999}
          value={place}
          aria-describedby={`${key}-place-hint`}
          onChange={(e) => setPlace(e.target.value)}
        />
        <small id={`${key}-place-hint`}>
          Lower numbers come first. Cards without one come after, by name.
        </small>
      </div>
      <div className="portal-actions">
        <button type="submit" className="portal-button" disabled={!changed || busy}>
          {busy ? "Saving..." : "Save card settings"}
        </button>
      </div>
      {saved && <output>{saved}</output>}
      {error && (
        <p className="portal-error" role="alert">
          {error}
        </p>
      )}
    </form>
  );
}
