import { useRef, useState } from "react";
import { linkHref, photoUrl } from "./api";
import CountMark from "./CountMark";
import PageTitle from "./PageTitle";
import { usePortal } from "./PortalContext";
import VentureForm from "./VentureForm";
import VentureImage from "../../shared/VentureImage";
import { siteStatus } from "./siteApproval";
import {
  SORTS,
  canClearFilters,
  clearedFilters,
  filterCount,
  findVentures,
  programName,
  programOptions,
  sectorsOf,
  statusLabel,
  statusOf,
} from "../../shared/ventureSearch";
import { VENTURE_SECTORS, VENTURE_STATUSES } from "../../shared/contract";
import { STAGE_OPTIONS } from "./ventureOptions";
import {
  ActiveFilters,
  FilterPopover,
  VentureFilterFields,
  VentureSearch,
} from "../../shared/VentureFilters";
import { useVentureFilters } from "../../shared/useVentureFilters";
import "./Ventures.css";

const LINKS = [
  ["website", "Website"],
  ["instagram", "Instagram"],
  ["linkedin", "LinkedIn"],
  ["deckUrl", "Pitch deck"],
];

// The mark founders and admins see on a venture that is on entcornell.com.
const SITE_MARKS = { shown: "On entcornell.com" };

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
        <VentureImage
          src={logo}
          loading="lazy"
          fallback={<span aria-hidden="true">{venture.name}</span>}
        />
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
  const [filters, change] = useVentureFilters(SORTS);
  const filtersButton = useRef(null);
  // "new", a venture's id, or null. The venture itself comes from the latest data.
  const [editing, setEditing] = useState(null);
  const addRef = useRef(null);

  const ventures = data.ventures;
  const results = findVentures(ventures, filters, peopleById);
  // A program in the address that no venture lists still shows, so it can be turned off.
  const programs = programOptions(
    filters.program ? [...ventures, { programs: [programName(filters.program)] }] : ventures,
  );
  const resultsLabel = `${results.length} ${results.length === 1 ? "venture" : "ventures"}`;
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
        <VentureSearch
          aria-label="Search ventures"
          placeholder="Search ventures"
          value={filters.q}
          onSearch={(q) => change({ q })}
        />
        <FilterPopover
          className="portal-venture-filters"
          count={filterCount(filters)}
          showLabel={`Show ${resultsLabel}`}
          canClear={canClearFilters(filters, SORTS)}
          buttonRef={filtersButton}
          onClear={() => change(clearedFilters(SORTS))}
        >
          <VentureFilterFields
            filters={filters}
            change={change}
            sectors={VENTURE_SECTORS}
            statuses={VENTURE_STATUSES}
            programs={programs}
            showHiring
            sorts={SORTS}
          />
        </FilterPopover>
      </div>
      <p className="portal-hint">Names, one-liners, descriptions, founders.</p>

      <div className="portal-bar portal-venture-bar">
        <ActiveFilters filters={filters} change={change} sorts={SORTS} buttonRef={filtersButton} />
        <output>{resultsLabel}</output>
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
