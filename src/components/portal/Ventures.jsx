import { useRef, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { linkHref, photoUrl } from "./api";
import CountMark from "./CountMark";
import PageTitle from "./PageTitle";
import { usePortal } from "./PortalContext";
import VentureForm from "./VentureForm";
import { siteStatus } from "./siteApproval";
import {
  SORTS,
  filterParams,
  findVentures,
  programOptions,
  readFilters,
  sectorsOf,
  statusLabel,
  statusOf,
} from "./ventureFilters";
import { STAGE_OPTIONS, VENTURE_SECTORS, VENTURE_STATUSES } from "./ventureOptions";
import "./Ventures.css";

const LINKS = [
  ["website", "Website"],
  ["instagram", "Instagram"],
  ["linkedin", "LinkedIn"],
  ["deckUrl", "Pitch deck"],
];

// The mark founders and admins see on a venture that is on entcornell.com, or waiting for it.
const SITE_MARKS = { shown: "On entcornell.com", waiting: "Waiting for approval" };

function VentureCard({ venture, onEdit }) {
  const { peopleById, openPerson, me, isAdmin } = usePortal();
  const logo = photoUrl(venture.logo);
  const status = statusLabel(statusOf(venture));
  const founders = (venture.founderIds ?? []).filter((id) => peopleById.has(id));
  const links = LINKS.map(([key, label]) => [key, label, linkHref(venture[key])]).filter(
    ([, , href]) => href,
  );
  const tags = sectorsOf(venture);
  const stage = STAGE_OPTIONS.find(({ value }) => value === venture.stage)?.label;
  const ownsIt = isAdmin || Boolean(me && venture.founderIds?.includes(me.id));
  const site = ownsIt ? siteStatus(venture) : "off";

  return (
    <li className="portal-venture">
      <div className="portal-venture-logo">
        {logo ? (
          <img src={logo} alt="" loading="lazy" />
        ) : (
          <span aria-hidden="true">{venture.name}</span>
        )}
      </div>
      <div className="portal-venture-body">
        <h2>{venture.name}</h2>
        {(venture.tagline || venture.description) && (
          <p className="portal-venture-line">{venture.tagline || venture.description}</p>
        )}
        {(tags.length > 0 || status || venture.hiring || stage || SITE_MARKS[site]) && (
          <p className="portal-venture-tags">
            {tags.map((sector) => (
              <span key={sector} className="portal-tag">
                {sector}
              </span>
            ))}
            {status && <span className="portal-tag is-status">{status}</span>}
            {venture.hiring && <span className="portal-tag is-role">Hiring</span>}
            {stage && <span className="portal-venture-stage">{stage}</span>}
            {SITE_MARKS[site] && (
              <span className={`portal-venture-site is-${site}`}>{SITE_MARKS[site]}</span>
            )}
          </p>
        )}
        {(founders.length > 0 || venture.otherFounders) && (
          <p className="portal-venture-founders">
            Founded by{" "}
            {founders.map((id, index) => (
              <span key={id}>
                {index > 0 && ", "}
                <button type="button" className="portal-link" onClick={() => openPerson(id)}>
                  {peopleById.get(id).name}
                </button>
              </span>
            ))}
            {venture.otherFounders && `${founders.length ? ", " : ""}${venture.otherFounders}`}
            {venture.foundedYear && <span> in {venture.foundedYear}</span>}
          </p>
        )}
        {venture.programs?.length > 0 && (
          <p className="portal-venture-programs">{venture.programs.join(" · ")}</p>
        )}
        {(links.length > 0 || onEdit) && (
          <p className="portal-venture-links">
            {links.map(([key, label, href]) => (
              <a key={key} href={href} target="_blank" rel="noopener noreferrer">
                {label}
              </a>
            ))}
            {onEdit && (
              <button
                type="button"
                className="portal-link"
                aria-label={`Edit ${venture.name}`}
                onClick={() => onEdit(venture.id)}
              >
                Edit
              </button>
            )}
          </p>
        )}
      </div>
    </li>
  );
}

export default function Ventures() {
  const { data, peopleById, canWrite } = usePortal();
  const [params, setParams] = useSearchParams();
  const filters = readFilters(params);
  const active =
    filters.sectors.length + Boolean(filters.program) + Boolean(filters.status) + filters.hiring;
  const [filtersOpen, setFiltersOpen] = useState(active > 0);
  // "new", a venture's id, or null. The venture itself comes from the latest data.
  const [editing, setEditing] = useState(null);
  const addRef = useRef(null);

  const change = (next) => setParams(filterParams({ ...filters, ...next }), { replace: true });
  const toggleSector = (sector) =>
    change({
      sectors: filters.sectors.includes(sector)
        ? filters.sectors.filter((s) => s !== sector)
        : [...filters.sectors, sector],
    });

  const ventures = data.ventures;
  const results = findVentures(ventures, filters, peopleById);
  const programs = programOptions(ventures);
  const editingVenture =
    editing && editing !== "new" ? ventures.find((v) => v.id === editing) : null;

  return (
    <>
      <PageTitle aside={<CountMark number={ventures.length} label="ventures by brothers" />}>
        Ventures
      </PageTitle>
      <p className="portal-intro">
        What brothers and alumni are building, and who to ask about it.
      </p>
      {canWrite ? (
        <button
          ref={addRef}
          type="button"
          className="portal-button portal-venture-add"
          onClick={() => setEditing("new")}
        >
          Add your venture
        </button>
      ) : (
        <p className="portal-hint portal-venture-add">
          Signed in with the brother password, you can only read. Sign in with Google to add your
          venture.
        </p>
      )}

      <div className="portal-search">
        <input
          type="search"
          aria-label="Search ventures"
          placeholder="Search ventures"
          value={filters.q}
          onChange={(e) => change({ q: e.target.value })}
        />
        <button
          type="button"
          className="portal-button is-outline"
          aria-expanded={filtersOpen}
          aria-controls="portal-venture-filters"
          onClick={() => setFiltersOpen((open) => !open)}
        >
          Filter{active > 0 && ` (${active})`}
        </button>
      </div>
      <p className="portal-hint">Names, one-liners, descriptions, founders.</p>

      <div id="portal-venture-filters" className="portal-venture-filters" hidden={!filtersOpen}>
        <fieldset>
          <legend>Sectors</legend>
          <ul className="portal-chips">
            {VENTURE_SECTORS.map((sector) => (
              <li key={sector}>
                <button
                  type="button"
                  className="portal-chip"
                  aria-pressed={filters.sectors.includes(sector)}
                  onClick={() => toggleSector(sector)}
                >
                  {sector}
                </button>
              </li>
            ))}
          </ul>
        </fieldset>
        <div className="portal-filters">
          <label>
            Program
            <select value={filters.program} onChange={(e) => change({ program: e.target.value })}>
              <option value="">All</option>
              {programs.map((program) => (
                <option key={program}>{program}</option>
              ))}
            </select>
          </label>
          <label>
            Status
            <select value={filters.status} onChange={(e) => change({ status: e.target.value })}>
              <option value="">Any</option>
              {VENTURE_STATUSES.map(({ value, label }) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
          </label>
          <label className="portal-check">
            <input
              type="checkbox"
              checked={filters.hiring}
              onChange={(e) => change({ hiring: e.target.checked })}
            />
            Hiring
          </label>
        </div>
      </div>

      <div className="portal-bar">
        <output>
          {results.length} {results.length === 1 ? "venture" : "ventures"}
        </output>
        {(filters.q || active > 0) && (
          <button
            type="button"
            className="portal-link"
            onClick={() =>
              setParams(filters.sort === "recent" ? {} : { sort: filters.sort }, { replace: true })
            }
          >
            Clear
          </button>
        )}
        <fieldset className="portal-choices">
          <legend>Sort</legend>
          {SORTS.map((option) => (
            <button
              key={option.id}
              type="button"
              aria-pressed={filters.sort === option.id}
              onClick={() => change({ sort: option.id })}
            >
              {option.label}
            </button>
          ))}
        </fieldset>
      </div>

      {results.length > 0 ? (
        <ul className="portal-ventures">
          {results.map((venture) => (
            <VentureCard
              key={venture.id}
              venture={venture}
              // The API says who may change each venture: its founders, or any member when it
              // has none, and admins. canEdit is read only, never sent back.
              onEdit={canWrite && venture.canEdit === true ? setEditing : null}
            />
          ))}
        </ul>
      ) : (
        <p className="portal-empty">
          {ventures.length ? "No venture matches that search." : "No ventures yet."}
        </p>
      )}

      {editing && (editing === "new" || editingVenture) && (
        <VentureForm
          key={editing}
          venture={editingVenture}
          onClose={() => {
            if (editing === "new") addRef.current?.focus();
            setEditing(null);
          }}
          onDeleted={() => {
            addRef.current?.focus();
            setEditing(null);
          }}
        />
      )}
    </>
  );
}
