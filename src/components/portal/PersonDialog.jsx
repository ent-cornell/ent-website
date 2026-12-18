import { useEffect, useRef } from "react";
import { Link } from "react-router-dom";
import AdminSiteRole from "./AdminSiteRole";
import DeleteRecord from "./DeleteRecord";
import PersonDetails, { Avatar } from "./PersonDetails";
import { usePortal } from "./PortalContext";
import { useModalDialog } from "./useModalDialog";

// What deleting a profile does beyond hiding it (portal-api: DELETE /people/:id is a soft delete,
// and an account linked to a deleted person counts as having no profile).
const DELETE_NOTE =
  "No brother sees the profile from then on, and their name leaves the founders of their " +
  "ventures (one with no other founder can then be changed by any member). An account linked to " +
  "it stays active with no profile and could make a new one: to shut them out, also disable the " +
  "account in Admin, Accounts.";

// `matches` are the people with the most in common: [{ person, shared }].
export default function PersonDialog({ person, matches = [], onOpen, onClose }) {
  const { me } = usePortal();
  const ref = useRef(null);
  useModalDialog(ref);
  useEffect(() => {
    const dialog = ref.current;
    // A click on the backdrop lands on the dialog itself. Keyboards have Escape and Close.
    const onClick = (e) => {
      if (e.target === dialog) onClose();
    };
    dialog.addEventListener("click", onClick);
    return () => dialog.removeEventListener("click", onClick);
  }, [onClose]);

  return (
    <dialog ref={ref} className="portal-dialog" aria-labelledby="portal-person" onClose={onClose}>
      {/* Keyed, so choosing someone from "Most in common" starts again from the top. */}
      <div key={person.id ?? person.email} className="portal-dialog-body">
        <button type="button" className="portal-close" aria-label="Close" onClick={onClose}>
          &times;
        </button>
        <div className="portal-person-head">
          <Avatar person={person} />
          <div>
            <h2 id="portal-person">{person.name}</h2>
            {person.isAlum && <span className="portal-tag">Alumni</span>}
            {person.role && <span className="portal-tag is-role">{person.role}</span>}
          </div>
        </div>
        <PersonDetails person={person} />
        {/* A member's own card: profiles are edited on Account, which a phone's nav can hide. */}
        {me && me.id === person.id && (
          <Link
            to="/portal/account"
            className="portal-button is-outline portal-edit-own"
            onClick={onClose}
          >
            Edit your profile
          </Link>
        )}
        {matches.length > 0 && (
          <section className="portal-common" aria-labelledby="portal-common">
            <h3 id="portal-common">Most in common with</h3>
            <ul>
              {matches.map(({ person: match, shared }) => (
                <li key={match.id ?? match.email}>
                  <button type="button" onClick={() => onOpen(match)}>
                    <Avatar person={match} />
                    <span>
                      <strong>{match.name}</strong>
                      <span>{shared.join(", ")}</span>
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          </section>
        )}
        {/* Admins only: these render nothing for anyone else. */}
        {person.id && <AdminSiteRole id={person.id} />}
        {person.id && (
          <DeleteRecord
            collection="people"
            id={person.id}
            label={person.name}
            note={DELETE_NOTE}
            onDeleted={onClose}
          />
        )}
      </div>
    </dialog>
  );
}
