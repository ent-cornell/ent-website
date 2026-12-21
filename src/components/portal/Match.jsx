import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { api, photoUrl } from "./api";
import PageTitle from "./PageTitle";
import { Avatar } from "./PersonDetails";
import { usePortal } from "./PortalContext";
import "./Match.css";

const byName = (a, b) => a.name.localeCompare(b.name);

/** GET /match for a person: their own matches when `personId` is the signed-in member. */
function useMatches(personId, own) {
  const [result, setResult] = useState(null);
  useEffect(() => {
    if (!personId) return undefined;
    let live = true;
    const path = own ? "match" : `match?personId=${encodeURIComponent(personId)}`;
    api.get(path).then(
      (body) => live && setResult({ personId, body }),
      (error) => live && setResult({ personId, error }),
    );
    return () => {
      live = false;
    };
  }, [personId, own]);
  return result?.personId === personId ? result : null;
}

function Reasons({ reasons }) {
  return (
    <ul className="portal-reasons">
      {reasons.map((reason) => (
        <li key={reason}>{reason}</li>
      ))}
    </ul>
  );
}

function Brother({ person, reasons, onOpen }) {
  const year = person.gradYear ? `'${String(person.gradYear).slice(2)}` : null;
  const about = [
    person.pledgeClass,
    person.status === "alumni" ? `Alum ${year ?? ""}`.trim() : year,
    [person.currentTitle, person.currentCompany].filter(Boolean).join(", "),
  ].filter(Boolean);
  return (
    <li>
      <button type="button" className="portal-match" onClick={() => onOpen(person.id)}>
        <Avatar person={{ image: photoUrl(person.photo) ?? "/emblem.svg" }} />
        <span className="portal-match-text">
          <span className="portal-match-name">{person.name}</span>
          {about.length > 0 && <span className="portal-match-about">{about.join(", ")}</span>}
          <Reasons reasons={reasons} />
        </span>
      </button>
    </li>
  );
}

function Professional({ contact, reasons }) {
  const about = [contact.title, contact.organization].filter(Boolean).join(", ");
  return (
    <li>
      <Link
        className="portal-match"
        to={`/portal/professionals?q=${encodeURIComponent(contact.name)}`}
      >
        <span className="portal-match-text">
          <span className="portal-match-name">{contact.name}</span>
          {about && <span className="portal-match-about">{about}</span>}
          <Reasons reasons={reasons} />
        </span>
      </Link>
    </li>
  );
}

function Results({ result, own, name }) {
  const { data, peopleById, openPerson } = usePortal();
  if (!result) return <output className="portal-empty">Finding matches...</output>;
  if (result.error) {
    return (
      <p className="portal-empty" role="alert">
        {result.error.message}
      </p>
    );
  }

  const contactsById = new Map(data.contacts.map((contact) => [contact.id, contact]));
  const people = result.body.people
    .map((match) => ({ ...match, person: peopleById.get(match.personId) }))
    .filter((match) => match.person);
  const contacts = result.body.contacts
    .map((match) => ({ ...match, contact: contactsById.get(match.contactId) }))
    .filter((match) => match.contact);

  if (people.length === 0 && contacts.length === 0) {
    return (
      <p className="portal-empty">
        {own ? "Nothing in common yet. " : `Nothing in common with ${name} yet. `}
        Industries, interests, skills and what {own ? "you're" : "they're"} looking for make the
        matches.
        {own && (
          <>
            {" "}
            <Link to="/portal/profile">Fill in your profile</Link>.
          </>
        )}
      </p>
    );
  }

  return (
    <>
      {people.length > 0 && (
        <section className="portal-group" aria-labelledby="portal-match-brothers">
          <h2 id="portal-match-brothers">
            Brothers <span>{people.length}</span>
          </h2>
          <ul className="portal-list">
            {people.map(({ person, reasons }) => (
              <Brother key={person.id} person={person} reasons={reasons} onOpen={openPerson} />
            ))}
          </ul>
        </section>
      )}
      {contacts.length > 0 && (
        <section className="portal-group" aria-labelledby="portal-match-professionals">
          <h2 id="portal-match-professionals">
            Professionals <span>{contacts.length}</span>
          </h2>
          <ul className="portal-list">
            {contacts.map(({ contact, reasons }) => (
              <Professional key={contact.id} contact={contact} reasons={reasons} />
            ))}
          </ul>
        </section>
      )}
    </>
  );
}

export default function Match() {
  const { data, me, peopleById } = usePortal();
  // A member starts on their own matches; the brother password picks someone first.
  const [personId, setPersonId] = useState(me?.id ?? "");
  const own = Boolean(me) && personId === me.id;
  const result = useMatches(personId, own);
  const person = peopleById.get(personId) ?? (own ? me : null);
  // A hidden profile is left out of the list, except for the member it belongs to.
  const missing = me && !data.people.some((p) => p.id === me.id);
  const people = [...data.people, ...(missing ? [me] : [])].sort(byName);

  return (
    <>
      <PageTitle>Match</PageTitle>
      <p className="portal-intro">
        Brothers and professionals who share what you care about, and why. Matches come from
        industries, interests, skills, ventures and what each person is looking for.
      </p>

      <label className="portal-field portal-match-who">
        {me ? "Matches for" : "Whose matches?"}
        <select value={personId} onChange={(e) => setPersonId(e.target.value)}>
          {!me && <option value="">Choose a brother</option>}
          {people.map((p) => (
            <option key={p.id} value={p.id}>
              {p.id === me?.id ? `${p.name} (you)` : p.name}
            </option>
          ))}
        </select>
      </label>

      {personId ? (
        <Results result={result} own={own} name={person?.name ?? "them"} />
      ) : (
        <p className="portal-empty portal-match-start">
          Choose a brother to see who they should meet.
        </p>
      )}
    </>
  );
}
