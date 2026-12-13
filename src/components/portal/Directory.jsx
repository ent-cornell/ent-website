import { useState } from "react";
import { useSearchParams } from "react-router-dom";
import { FILTERS, findPeople } from "./people";
import PersonDetails, { Avatar } from "./PersonDetails";

function PersonCard({ person }) {
  return (
    <li>
      <details className="portal-card">
        <summary>
          <Avatar person={person} />
          <span className="portal-card-text">
            <span className="portal-card-name">
              {person.name}
              {person.isAlum && <span className="portal-tag">Alumni</span>}
              {person.role && <span className="portal-tag is-role">{person.role}</span>}
            </span>
            <span className="portal-card-line">
              {person.major}, {person.year}
            </span>
          </span>
          {person.location && <span className="portal-card-place">{person.location}</span>}
        </summary>
        <PersonDetails person={person} />
      </details>
    </li>
  );
}

export default function Directory() {
  // The search lives in the address, so History can link to a person.
  const [params, setParams] = useSearchParams();
  const query = params.get("q") ?? "";
  const [chosen, setChosen] = useState({});
  const [filtersOpen, setFiltersOpen] = useState(false);

  const search = (text) => setParams(text ? { q: text } : {}, { replace: true });
  const clear = () => {
    setChosen({});
    search("");
  };

  const results = findPeople(query, chosen);
  const active = Object.values(chosen).filter(Boolean).length;

  return (
    <>
      <h1>Member Directory</h1>
      <div className="portal-search">
        <input
          type="search"
          aria-label="Search members"
          placeholder="Name, major, hobby..."
          value={query}
          onChange={(e) => search(e.target.value)}
        />
        <button
          type="button"
          className="portal-button is-outline"
          aria-expanded={filtersOpen}
          aria-controls="portal-filters"
          onClick={() => setFiltersOpen((open) => !open)}
        >
          Filter{active > 0 && ` (${active})`}
        </button>
      </div>

      <div id="portal-filters" className="portal-filters" hidden={!filtersOpen}>
        {FILTERS.map(({ id, label, options }) => (
          <label key={id}>
            {label}
            <select
              value={chosen[id] ?? ""}
              onChange={(e) => setChosen({ ...chosen, [id]: e.target.value })}
            >
              <option value="">All</option>
              {options.map((option) => (
                <option key={option}>{option}</option>
              ))}
            </select>
          </label>
        ))}
      </div>

      <output className="portal-count">
        {results.length} {results.length === 1 ? "member" : "members"}
        {(query || active > 0) && (
          <button type="button" className="portal-link" onClick={clear}>
            Clear
          </button>
        )}
      </output>

      {results.length > 0 ? (
        <ul className="portal-list">
          {results.map((person) => (
            <PersonCard key={person.email} person={person} />
          ))}
        </ul>
      ) : (
        <p className="portal-empty">Nobody matches that search.</p>
      )}
    </>
  );
}
