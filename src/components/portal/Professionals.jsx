import { useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
import {
  CONTACT_CATEGORIES,
  INTERACTION_TYPES,
  WARMTH,
  optionLabel,
} from "../../../portal-api/lib/schema.js";
import { linkHref, mailHref } from "./api";
import CountMark from "./CountMark";
import PageTitle from "./PageTitle";
import RecordForm from "./ProfessionalForms";
import { usePortal } from "./PortalContext";
import "./Professionals.css";

const SORTS = [
  { id: "recent", label: "Recent" },
  { id: "name", label: "A to Z" },
];
const VIEWS = [
  { id: "people", label: "Professionals" },
  { id: "timeline", label: "Timeline" },
];

const norm = (text) =>
  String(text ?? "")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase();

// Newest first; interactions logged the same day keep the order they were added.
const newestFirst = (a, b) =>
  String(b.date ?? "").localeCompare(String(a.date ?? "")) ||
  String(b.createdAt ?? "").localeCompare(String(a.createdAt ?? ""));

/** "2026-12-03" as "Dec 3, 2026", the same day in every time zone. */
function formatDate(date) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date ?? "")) return date ?? "";
  return new Date(`${date}T00:00:00Z`).toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
    timeZone: "UTC",
  });
}

/** Today's date in the visitor's own time zone, as the API writes dates: 2026-12-03. */
function today() {
  const now = new Date();
  const pad = (n) => String(n).padStart(2, "0");
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

const role = (contact) => [contact.title, contact.organization].filter(Boolean).join(", ");

/** Each professional with their interactions, newest first, and the brothers who know them. */
function connect(data) {
  const interactions = [...data.interactions].sort(newestFirst);
  const byContact = new Map();
  for (const interaction of interactions) {
    for (const id of interaction.contactIds ?? []) {
      byContact.set(id, [...(byContact.get(id) ?? []), interaction]);
    }
  }
  const entries = data.contacts.map((contact) => {
    const logged = byContact.get(contact.id) ?? [];
    const brothers = new Set([
      ...(contact.ownerIds ?? []),
      ...logged.flatMap((interaction) => interaction.personIds ?? []),
    ]);
    return { contact, interactions: logged, brotherIds: [...brothers], latest: logged[0]?.date };
  });
  return { entries, interactions };
}

const matchesWords = (query, fields) => {
  const words = norm(query).split(/\s+/).filter(Boolean);
  const text = norm(fields.join(" "));
  return words.every((word) => text.includes(word));
};

function fits(entry, query, chosen) {
  const { contact } = entry;
  if (chosen.category && contact.category !== chosen.category) return false;
  if (chosen.industry && !(contact.tags ?? []).some((tag) => norm(tag) === chosen.industry)) {
    return false;
  }
  if (chosen.brother && !entry.brotherIds.includes(chosen.brother)) return false;
  return matchesWords(query, [contact.name, contact.title, contact.organization]);
}

function Brothers({ ids }) {
  const { peopleById, openPerson } = usePortal();
  // Hidden people never reach the browser: they are left out here too.
  const people = ids.map((id) => peopleById.get(id)).filter(Boolean);
  if (people.length === 0) return null;
  return (
    <ul className="portal-brothers">
      {people.map((person) => (
        <li key={person.id}>
          <button type="button" onClick={() => openPerson(person.id)}>
            {person.name}
          </button>
        </li>
      ))}
    </ul>
  );
}

function Interaction({ interaction, contacts, onEdit }) {
  const { canWrite } = usePortal();
  return (
    <li className="portal-interaction">
      <p className="portal-interaction-when">
        <time dateTime={interaction.date}>{formatDate(interaction.date)}</time>
        <span className="portal-tag">{optionLabel(INTERACTION_TYPES, interaction.type)}</span>
        {canWrite && (
          <button
            type="button"
            className="portal-link portal-edit"
            aria-label={`Edit ${interaction.title}`}
            onClick={() => onEdit(interaction)}
          >
            Edit
          </button>
        )}
      </p>
      <h4>{interaction.title}</h4>
      {(interaction.organization || contacts?.length > 0) && (
        <p className="portal-interaction-with">
          {[contacts?.map((contact) => contact.name).join(", "), interaction.organization]
            .filter(Boolean)
            .join(", ")}
        </p>
      )}
      {interaction.summary && <p>{interaction.summary}</p>}
      {interaction.outcome && (
        <p>
          <strong>Outcome:</strong> {interaction.outcome}
        </p>
      )}
      <Brothers ids={interaction.personIds ?? []} />
      {interaction.links?.length > 0 && (
        <ul className="portal-interaction-links">
          {interaction.links.map((link) => (
            <li key={link}>
              {linkHref(link) ? (
                <a href={linkHref(link)} target="_blank" rel="noopener noreferrer">
                  {link.replace(/^https?:\/\/(www\.)?/, "")}
                </a>
              ) : (
                link
              )}
            </li>
          ))}
        </ul>
      )}
    </li>
  );
}

function Contact({ entry, open, onLog, onEdit }) {
  const { canWrite } = usePortal();
  const { contact, interactions, brotherIds } = entry;
  const rows = [
    ["Kind", optionLabel(CONTACT_CATEGORIES, contact.category)],
    ["Relationship", optionLabel(WARMTH, contact.warmth)],
    ["City", contact.location],
    ["Can help with", contact.canHelpWith],
    ["Tags", (contact.tags ?? []).join(", ")],
    // The API leaves notes and emails out for the brother password.
    ["Notes", contact.notes],
  ].filter(([, value]) => value);
  const links = [
    ["Email", mailHref(contact.email)],
    ["LinkedIn", linkHref(contact.linkedin)],
    ["Website", linkHref(contact.website)],
  ].filter(([, href]) => href);

  return (
    <li>
      <details className="portal-contact" open={open}>
        <summary>
          <span className="portal-contact-name">
            {contact.name}
            {contact.doNotContact && <span className="portal-tag is-role">Do not contact</span>}
          </span>
          <span className="portal-contact-role">{role(contact)}</span>
          <span className="portal-contact-last">
            {entry.latest ? (
              <time dateTime={entry.latest}>{formatDate(entry.latest)}</time>
            ) : (
              "Not yet"
            )}
          </span>
        </summary>
        <div className="portal-contact-body">
          {canWrite && (
            <button
              type="button"
              className="portal-link portal-edit"
              aria-label={`Edit ${contact.name}`}
              onClick={() => onEdit("contacts", contact)}
            >
              Edit
            </button>
          )}
          {rows.length > 0 && (
            <dl>
              {rows.map(([label, value]) => (
                <div key={label}>
                  <dt>{label}</dt>
                  <dd>{value}</dd>
                </div>
              ))}
            </dl>
          )}
          {links.length > 0 && (
            <p className="portal-contact-links">
              {links.map(([label, href]) => (
                <a
                  key={label}
                  href={href}
                  {...(label === "Email" ? {} : { target: "_blank", rel: "noopener noreferrer" })}
                >
                  {label}
                </a>
              ))}
            </p>
          )}
          {brotherIds.length > 0 && (
            <>
              <h3>Brothers who know them</h3>
              <Brothers ids={brotherIds} />
            </>
          )}
          <div className="portal-contact-log">
            <h3>Interactions</h3>
            {canWrite && (
              <button type="button" className="portal-link" onClick={() => onLog(contact)}>
                Log an interaction
              </button>
            )}
          </div>
          {interactions.length > 0 ? (
            <ol className="portal-interactions">
              {interactions.map((interaction) => (
                <Interaction
                  key={interaction.id}
                  interaction={interaction}
                  onEdit={(item) => onEdit("interactions", item)}
                />
              ))}
            </ol>
          ) : (
            <p className="portal-empty">Nothing logged yet.</p>
          )}
        </div>
      </details>
    </li>
  );
}

export default function Professionals() {
  const { data, canWrite, me, peopleById } = usePortal();
  // The search lives in the address, so Match can link to a professional.
  const [params, setParams] = useSearchParams();
  const query = params.get("q") ?? "";
  const [chosen, setChosen] = useState({});
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [sort, setSort] = useState(SORTS[0]);
  const [view, setView] = useState(VIEWS[0]);
  const [form, setForm] = useState(null);
  const [notice, setNotice] = useState("");

  const { entries, interactions } = useMemo(() => connect(data), [data]);
  const contactsById = useMemo(
    () => new Map(data.contacts.map((contact) => [contact.id, contact])),
    [data.contacts],
  );

  const filters = useMemo(() => {
    const tags = new Map();
    for (const contact of data.contacts) {
      for (const tag of contact.tags ?? []) if (!tags.has(norm(tag))) tags.set(norm(tag), tag);
    }
    const brothers = new Set(entries.flatMap((entry) => entry.brotherIds));
    const people = [...brothers]
      .map((id) => peopleById.get(id))
      .filter(Boolean)
      .sort((a, b) => a.name.localeCompare(b.name));
    return [
      { id: "category", label: "Kind", options: CONTACT_CATEGORIES },
      {
        id: "industry",
        label: "Industry",
        options: [...tags]
          .map(([value, label]) => ({ value, label }))
          .sort((a, b) => a.label.localeCompare(b.label)),
      },
      {
        id: "brother",
        label: "Known by",
        options: people.map((person) => ({ value: person.id, label: person.name })),
      },
    ];
  }, [data.contacts, entries, peopleById]);

  const search = (text) => setParams(text ? { q: text } : {}, { replace: true });
  const clear = () => {
    setChosen({});
    search("");
  };
  const active = Object.values(chosen).filter(Boolean).length;

  const results = entries.filter((entry) => fits(entry, query, chosen));
  if (sort.id === "name") results.sort((a, b) => a.contact.name.localeCompare(b.contact.name));
  else {
    results.sort(
      (a, b) =>
        String(b.latest ?? "").localeCompare(String(a.latest ?? "")) ||
        a.contact.name.localeCompare(b.contact.name),
    );
  }

  // The timeline uses the same search and filters, through each interaction's professionals.
  const timeline = interactions.filter((interaction) => {
    const linked = (interaction.contactIds ?? []).map((id) => contactsById.get(id)).filter(Boolean);
    if (chosen.brother && !(interaction.personIds ?? []).includes(chosen.brother)) return false;
    if (chosen.category && !linked.some((contact) => contact.category === chosen.category)) {
      return false;
    }
    const tagged = (contact) => (contact.tags ?? []).some((tag) => norm(tag) === chosen.industry);
    if (chosen.industry && !linked.some(tagged)) return false;
    return matchesWords(query, [
      interaction.title,
      interaction.organization,
      ...linked.flatMap((contact) => [contact.name, contact.title, contact.organization]),
    ]);
  });

  const log = (contact) =>
    setForm({
      collection: "interactions",
      start: {
        date: today(),
        contactIds: contact ? [contact.id] : [],
        organization: contact?.organization ?? "",
        personIds: me ? [me.id] : [],
      },
    });
  const add = () => setForm({ collection: "contacts", start: { ownerIds: me ? [me.id] : [] } });
  const edit = (collection, record) => {
    setNotice("");
    setForm({ collection, id: record.id });
  };
  // An edit reads the record from the data each time, so a reload brings its newest version.
  const editing = form?.id ? data[form.collection].find((record) => record.id === form.id) : null;
  const nameOf = (item) => (form.collection === "contacts" ? item.name : `"${item.title}"`);
  const saved = (item) => {
    if (form.id) setNotice(`Saved ${nameOf(item)}.`);
    else
      setNotice(form.collection === "contacts" ? `Added ${item.name}.` : `Logged "${item.title}".`);
    setForm(null);
  };
  const deleted = () => {
    setNotice(`Deleted ${nameOf(editing)}.`);
    setForm(null);
  };

  const count = view.id === "people" ? results.length : timeline.length;
  const noun =
    view.id === "people"
      ? count === 1
        ? "professional"
        : "professionals"
      : count === 1
        ? "interaction"
        : "interactions";

  return (
    <>
      <PageTitle aside={<CountMark number={data.contacts.length} label="professionals" />}>
        Professionals
      </PageTitle>
      <p className="portal-intro">
        The professionals ENT has worked with, every time we did, and the brothers who know them.
      </p>

      {canWrite ? (
        <div className="portal-actions">
          <button type="button" className="portal-button" onClick={add}>
            Add a professional
          </button>
          <button type="button" className="portal-button is-outline" onClick={() => log(null)}>
            Log an interaction
          </button>
        </div>
      ) : (
        <p className="portal-hint">
          Sign in with Google to add professionals and log interactions.
        </p>
      )}
      <output className="portal-hint portal-saved">{notice}</output>

      <div className="portal-search">
        <input
          type="search"
          aria-label="Search professionals"
          aria-describedby="portal-professionals-hint"
          placeholder="Search by name or company"
          value={query}
          onChange={(e) => search(e.target.value)}
        />
        <button
          type="button"
          className="portal-button is-outline"
          aria-expanded={filtersOpen}
          aria-controls="portal-professional-filters"
          onClick={() => setFiltersOpen((open) => !open)}
        >
          Filter{active > 0 && ` (${active})`}
        </button>
      </div>
      <p id="portal-professionals-hint" className="portal-hint">
        Names, companies and roles.
      </p>

      <div id="portal-professional-filters" className="portal-filters" hidden={!filtersOpen}>
        {filters.map(({ id, label, options }) => (
          <label key={id}>
            {label}
            <select
              value={chosen[id] ?? ""}
              onChange={(e) => setChosen({ ...chosen, [id]: e.target.value })}
            >
              <option value="">All</option>
              {options.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>
          </label>
        ))}
      </div>

      <div className="portal-bar">
        <output>
          {count} {noun}
        </output>
        {(query || active > 0) && (
          <button type="button" className="portal-link" onClick={clear}>
            Clear
          </button>
        )}
        <fieldset className="portal-choices">
          <legend>Show</legend>
          {VIEWS.map((option) => (
            <button
              key={option.id}
              type="button"
              aria-pressed={view === option}
              onClick={() => setView(option)}
            >
              {option.label}
            </button>
          ))}
        </fieldset>
        {view.id === "people" && (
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
        )}
      </div>

      {view.id === "people" ? (
        <>
          <div className="portal-contact-columns" aria-hidden="true">
            <span>Name</span>
            <span>Role</span>
            <span>Last time</span>
          </div>
          <ul className="portal-list" aria-label="Professionals">
            {results.map((entry) => (
              <Contact
                key={entry.contact.id}
                entry={entry}
                open={results.length === 1}
                onLog={log}
                onEdit={edit}
              />
            ))}
          </ul>
          {results.length === 0 && (
            <p className="portal-empty">
              {data.contacts.length === 0 ? "No professionals yet." : "Nobody matches that search."}
            </p>
          )}
        </>
      ) : (
        <>
          <ol className="portal-interactions is-timeline">
            {timeline.map((interaction) => (
              <Interaction
                key={interaction.id}
                interaction={interaction}
                onEdit={(item) => edit("interactions", item)}
                contacts={(interaction.contactIds ?? [])
                  .map((id) => contactsById.get(id))
                  .filter(Boolean)}
              />
            ))}
          </ol>
          {timeline.length === 0 && (
            <p className="portal-empty">
              {interactions.length === 0 ? "Nothing logged yet." : "Nothing matches that search."}
            </p>
          )}
        </>
      )}

      {form && (!form.id || editing) && (
        <RecordForm
          key={form.id ?? form.collection}
          collection={form.collection}
          record={editing}
          start={form.start}
          onClose={() => setForm(null)}
          onSaved={saved}
          onDeleted={deleted}
        />
      )}
    </>
  );
}
