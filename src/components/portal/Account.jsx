import { useState } from "react";
import PageTitle from "./PageTitle";
import { people } from "./people";
import PersonDetails, { Avatar } from "./PersonDetails";
import { usePortal } from "./PortalContext";

const mailTo = (subject, body) =>
  `mailto:ent.cornell@gmail.com?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;

// Choosing your name shows your own profile here. A member signed in with Google starts on
// their own.
export default function Account() {
  const { me, signOut } = usePortal();
  const [name, setName] = useState(me?.name ?? "");
  const person = people.find((p) => p.name === name);

  return (
    <>
      <PageTitle>Account</PageTitle>
      <label className="portal-field">
        Who are you?
        <select value={person ? name : ""} onChange={(e) => setName(e.target.value)}>
          <option value="">Choose your name</option>
          {people.map((p) => (
            <option key={p.email}>{p.name}</option>
          ))}
        </select>
      </label>

      {person && (
        <div className="portal-profile">
          <div className="portal-person-head">
            <Avatar person={person} />
            <h2>{person.name}</h2>
          </div>
          <PersonDetails person={person} />
        </div>
      )}

      <p>
        {person ? "Something out of date? " : "Not on the list? "}
        <a
          href={
            person
              ? mailTo(`Update my profile: ${person.name}`, "What should change:\n\nMy location: ")
              : mailTo("Add me to the directory", "Name:\nClass:\nYear:\nMajor:\nLocation:\n")
          }
        >
          {person ? "Ask us to update it" : "Ask us to add you"}
        </a>
        .
      </p>

      <button type="button" className="portal-button is-outline" onClick={signOut}>
        Sign out
      </button>
    </>
  );
}
