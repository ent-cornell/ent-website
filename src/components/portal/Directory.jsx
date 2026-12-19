import { useEffect, useRef, useState } from "react";
import { useSearchParams } from "react-router-dom";
import CountMark from "./CountMark";
import PageTitle from "./PageTitle";
import { useDirectory } from "./people";
import { Avatar } from "./PersonDetails";
import { usePortal } from "./PortalContext";

const EXAMPLES = ["pickleball", "Lambda", "hotel", "guitar", "fashion", "F1", "fintech"];

function PersonRow({ person, onOpen }) {
  return (
    <li>
      <button type="button" className="portal-row" onClick={() => onOpen(person.id)}>
        <Avatar person={person} />
        <span className="portal-row-name">
          {person.name}
          {person.role && <span className="portal-tag">{person.role}</span>}
          {/* Only admins get hidden people. */}
          {person.hidden && <span className="portal-tag">Hidden</span>}
        </span>
        <span className="portal-row-year">
          {person.isAlum && "Alum "}
          {person.year && <span>&#39;{person.year.slice(2)}</span>}
        </span>
        <span className="portal-row-major">{person.major}</span>
        <span className="portal-row-building">{person.ventures.join(", ")}</span>
        <span className="portal-row-class">{person.pledgeClass}</span>
      </button>
    </li>
  );
}

// Pressing "/" anywhere on the page goes to the search, unless the visitor is typing.
function useSlashToFocus(ref) {
  useEffect(() => {
    const onKey = (e) => {
      const typing = /^(INPUT|SELECT|TEXTAREA)$/.test(e.target.tagName);
      if (e.key !== "/" || typing || document.querySelector("dialog[open]")) return;
      e.preventDefault();
      ref.current.focus();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [ref]);
}

export default function Directory() {
  // The search lives in the address, so it can be shared as a link.
  const [params, setParams] = useSearchParams();
  const query = params.get("q") ?? "";
  const { people, filters, sorts, find } = useDirectory();
  const { openPerson } = usePortal();
  const [chosen, setChosen] = useState({});
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [sortId, setSortId] = useState(sorts[0].id);
  const sort = sorts.find((option) => option.id === sortId);
  // An example that finds somebody, picked once.
  const [example] = useState(() => {
    const found = EXAMPLES.filter((word) => find(word, {}).length > 0);
    return found.length ? found[Math.floor(Math.random() * found.length)] : "a name";
  });
  const searchRef = useRef(null);
  useSlashToFocus(searchRef);

  const search = (text) => setParams(text ? { q: text } : {}, { replace: true });
  const clear = () => {
    setChosen({});
    search("");
  };

  const results = find(query, chosen);
  const active = Object.values(chosen).filter(Boolean).length;
  // The total, split so it never reads as that many alumni.
  const alumni = people.filter((person) => person.isAlum).length;
  const brothers = people.length - alumni;
  const split = `${brothers} ${brothers === 1 ? "brother" : "brothers"} and ${alumni} ${alumni === 1 ? "alum" : "alumni"}`;

  return (
    <>
      <PageTitle aside={<CountMark number={people.length} label={split} />}>
        Member Directory
      </PageTitle>

      <div className="portal-search">
        <input
          ref={searchRef}
          type="search"
          aria-label="Search members"
          aria-describedby="portal-search-hint"
          placeholder={`Try "${example}"`}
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
      <p id="portal-search-hint" className="portal-hint">
        Names, majors, ventures, interests, clubs.
        <span className="portal-keyboard"> Press / to search.</span>
      </p>

      <div id="portal-filters" className="portal-filters" hidden={!filtersOpen}>
        {filters.map(({ id, label, options }) => (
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

      <div className="portal-bar">
        <output>
          {results.length} {results.length === 1 ? "member" : "members"}
        </output>
        {(query || active > 0) && (
          <button type="button" className="portal-link" onClick={clear}>
            Clear
          </button>
        )}
        <fieldset className="portal-choices">
          <legend>Sort</legend>
          {sorts.map((option) => (
            <button
              key={option.id}
              type="button"
              aria-pressed={sort === option}
              onClick={() => setSortId(option.id)}
            >
              {option.label}
            </button>
          ))}
        </fieldset>
      </div>

      <div className="portal-row portal-columns" aria-hidden="true">
        <span />
        <span>Name</span>
        <span>Year</span>
        <span>Studying</span>
        <span>Building</span>
        <span>Class</span>
      </div>

      {sort.sections(results).map(({ title, people: members }) => (
        <section key={title} className="portal-group">
          <h2>
            {title} <span>{members.length}</span>
          </h2>
          <ul className="portal-list">
            {members.map((person) => (
              <PersonRow key={person.id} person={person} onOpen={openPerson} />
            ))}
          </ul>
        </section>
      ))}
      {results.length === 0 && <p className="portal-empty">Nobody matches that search.</p>}
    </>
  );
}
