import { useEffect, useRef } from "react";
import { inCommonWith } from "./people";
import PersonDetails, { Avatar } from "./PersonDetails";

// `matches` replaces the directory's own "Most in common" for people from the portal API.
export default function PersonDialog({ person, matches: given, onOpen, onClose }) {
  const ref = useRef(null);
  useEffect(() => {
    const dialog = ref.current;
    if (!dialog.open) dialog.showModal();
    // A click on the backdrop lands on the dialog itself. Keyboards have Escape and Close.
    const onClick = (e) => {
      if (e.target === dialog) onClose();
    };
    dialog.addEventListener("click", onClick);
    return () => dialog.removeEventListener("click", onClick);
  }, [onClose]);
  const matches = given ?? inCommonWith(person);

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
      </div>
    </dialog>
  );
}
