import { useMemo, useState } from "react";
import ConnectionsGraph from "./ConnectionsGraph";
import PageTitle from "./PageTitle";
import { CONNECTIONS, useDirectory } from "./people";
import { usePortal } from "./PortalContext";

/** Topics with their people, biggest first, and the people without any topic. */
function connect(people, get) {
  const topics = new Map();
  const alone = [];
  for (const person of people) {
    const names = get(person);
    if (names.length === 0) alone.push(person);
    for (const name of names) topics.set(name, [...(topics.get(name) ?? []), person]);
  }
  const groups = [...topics].map(([name, members]) => ({ name, members }));
  groups.sort((a, b) => b.members.length - a.members.length || a.name.localeCompare(b.name));
  return { groups, alone };
}

export default function Connections() {
  const [mode, setMode] = useState(CONNECTIONS[0]);
  const [topic, setTopic] = useState(null);
  const [showAlone, setShowAlone] = useState(false);
  const { people } = useDirectory();
  const { openPerson } = usePortal();
  const { groups, alone } = useMemo(() => connect(people, mode.get), [people, mode]);
  const open = (person) => openPerson(person.id);

  return (
    <>
      <PageTitle>Connections</PageTitle>
      <p className="portal-intro">
        What we have in common. Choose a topic to light up its people, drag to arrange, and choose a
        person to open their profile.
      </p>

      <div className="portal-bar">
        <fieldset className="portal-choices">
          <legend>Connect by</legend>
          {CONNECTIONS.map((option) => (
            <button
              key={option.id}
              type="button"
              aria-pressed={mode === option}
              onClick={() => {
                setMode(option);
                setTopic(null);
              }}
            >
              {option.label}
            </button>
          ))}
        </fieldset>
        {alone.length > 0 && (
          <label className="portal-check">
            <input
              type="checkbox"
              checked={showAlone}
              onChange={(e) => setShowAlone(e.target.checked)}
            />
            Show the {alone.length} unconnected
          </label>
        )}
      </div>

      <ConnectionsGraph
        key={`${mode.id}-${showAlone}`}
        groups={groups}
        alone={showAlone ? alone : []}
        topic={topic}
        onTopic={setTopic}
        onPerson={open}
      />

      {/* The same information as text, which keyboards and screen readers can use. */}
      <h2 className="portal-subtitle">{mode.label}</h2>
      {groups.map(({ name, members }) => (
        <section key={name} className="portal-topic">
          <h3>
            <button
              type="button"
              aria-expanded={topic === name}
              onClick={() => setTopic(topic === name ? null : name)}
            >
              {name} <span className="portal-tag">{members.length}</span>
            </button>
          </h3>
          {topic === name && (
            <ul>
              {members.map((person) => (
                <li key={person.id}>
                  <button type="button" className="portal-link" onClick={() => open(person)}>
                    {person.name}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>
      ))}
    </>
  );
}
