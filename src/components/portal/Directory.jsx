import { useEffect, useRef, useState } from "react";
import { useSearchParams } from "react-router-dom";
import CountMark from "./CountMark";
import PageTitle from "./PageTitle";
import { FILTERS, SORTS, findPeople, people } from "./people";
import { Avatar } from "./PersonDetails";
import { usePersonDialog } from "./usePersonDialog";

const EXAMPLES = ["pickleball", "Lambda", "hotel", "guitar", "fashion", "F1", "fintech"].filter(
  (word) => findPeople(word, {}).length > 0,
);

function PersonRow({ person, onOpen }) {
  return (
    <li>
      <button type="button" className="portal-row" onClick={() => onOpen(person)}>
        <Avatar person={person} />
        <span className="portal-row-name">
          {person.name}
          {person.role && <span className="portal-tag">{person.role}</span>}
        </span>
        <span className="portal-row-year">
          {person.isAlum && "Alum "}
          <span>&#39;{person.year.slice(2)}</span>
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
  const [chosen, setChosen] = useState({});
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [sort, setSort] = useState(SORTS[0]);
  const [example] = useState(() => EXAMPLES[Math.floor(Math.random() * EXAMPLES.length)]);
  const [dialog, openPerson] = usePersonDialog();
  const searchRef = useRef(null);
  useSlashToFocus(searchRef);

  const search = (text) => setParams(text ? { q: text } : {}, { replace: true });
  const clear = () => {
    setChosen({});
    search("");
  };

  const results = findPeople(query, chosen);
  const active = Object.values(chosen).filter(Boolean).length;

  return (
    <>
      <PageTitle aside={<CountMark number={people.length} label="brothers and alumni" />}>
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
          {SORTS.map((option) => (
            <button
              key={option.id}
              type="button"
              aria-pressed={sort === option}
              onClick={() => setSort(option)}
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
              <PersonRow key={person.email} person={person} onOpen={openPerson} />
            ))}
          </ul>
        </section>
      ))}
      {results.length === 0 && <p className="portal-empty">Nobody matches that search.</p>}
      {dialog}
    </>
  );
}
