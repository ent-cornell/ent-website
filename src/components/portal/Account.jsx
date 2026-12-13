import { useState } from "react";
import { useOutletContext } from "react-router-dom";
import PageTitle from "./PageTitle";
import { people } from "./people";
import PersonDetails, { Avatar } from "./PersonDetails";
import { savedProfile, saveProfile } from "./portalAccess";

const mailTo = (subject, body) =>
  `mailto:ent.cornell@gmail.com?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;

// There are no personal accounts: everyone shares one password. Choosing your name only
// saves it in this browser, to show your own profile here.
export default function Account() {
  const { onSignOut } = useOutletContext();
  const [name, setName] = useState(savedProfile);
  const person = people.find((p) => p.name === name);

  const choose = (next) => {
    setName(next);
    saveProfile(next);
  };

  return (
    <>
      <PageTitle>Account</PageTitle>
      <label className="portal-field">
        Who are you?
        <select value={person ? name : ""} onChange={(e) => choose(e.target.value)}>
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

      <button type="button" className="portal-button is-outline" onClick={onSignOut}>
        Sign out
      </button>
    </>
  );
}
