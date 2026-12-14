import { useState } from "react";
import { useSearchParams } from "react-router-dom";
import { RESOURCE_CATEGORIES, SCHEMA, optionLabel } from "../../../portal-api/lib/schema.js";
import { api } from "./api";
import CountMark from "./CountMark";
import PageTitle from "./PageTitle";
import { usePortal } from "./PortalContext";
import { errorText, fieldError } from "./useLoad";
import "./Resources.css";

const FIELDS = SCHEMA.resources.fields;
const GROUPINGS = [
  { id: "category", label: "Category" },
  { id: "tag", label: "Tag" },
];
const EMPTY = { title: "", url: "", category: "", description: "", tags: "", pinned: false };

const categoryLabel = (value) => optionLabel(RESOURCE_CATEGORIES, value);

// Pinned first, then by title.
const byPin = (a, b) =>
  Number(Boolean(b.pinned)) - Number(Boolean(a.pinned)) || a.title.localeCompare(b.title);

function findResources(resources, query) {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  return resources.filter((r) => {
    const text = [r.title, r.description, r.url, categoryLabel(r.category), ...(r.tags ?? [])]
      .join(" ")
      .toLowerCase();
    return words.every((word) => text.includes(word));
  });
}

// Sections for the list. By tag, a resource shows under each of its tags.
function groupResources(resources, by) {
  if (by === "category") {
    return RESOURCE_CATEGORIES.map(({ value, label }) => ({
      title: label,
      items: resources.filter((r) => r.category === value).sort(byPin),
    })).filter((group) => group.items.length > 0);
  }
  const tags = new Map();
  for (const r of resources) {
    for (const tag of r.tags ?? []) tags.set(tag, [...(tags.get(tag) ?? []), r]);
  }
  const groups = [...tags]
    .sort(([a, left], [b, right]) => right.length - left.length || a.localeCompare(b))
    .map(([tag, items]) => ({ title: tag, items: items.sort(byPin) }));
  const untagged = resources.filter((r) => !r.tags?.length).sort(byPin);
  return untagged.length > 0 ? [...groups, { title: "No tags", items: untagged }] : groups;
}

function hostOf(url) {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return null;
  }
}

function ResourceItem({ resource, by }) {
  const host = resource.url && hostOf(resource.url);
  return (
    <li className="portal-resource">
      <h3>
        {resource.url ? (
          <a href={resource.url} target="_blank" rel="noreferrer">
            {resource.title}
          </a>
        ) : (
          resource.title
        )}
      </h3>
      {host && <p className="portal-resource-host">{host}</p>}
      {resource.description && <p>{resource.description}</p>}
      <p className="portal-resource-tags">
        {resource.pinned && <span className="portal-tag is-role">Pinned</span>}
        {by === "tag" && <span className="portal-tag">{categoryLabel(resource.category)}</span>}
        {by === "category" &&
          (resource.tags ?? []).map((tag) => (
            <span key={tag} className="portal-tag">
              {tag}
            </span>
          ))}
      </p>
    </li>
  );
}

function FieldNote({ error, name }) {
  const text = fieldError(error, name);
  return text ? <small className="portal-resource-field-error">{text}</small> : null;
}

// "pitch, decks , Pitch" is ["pitch", "decks"].
function parseTags(text) {
  const seen = new Set();
  return text
    .split(",")
    .map((tag) => tag.trim())
    .filter((tag) => {
      const key = tag.toLowerCase();
      if (!tag || seen.has(key)) return false;
      seen.add(key);
      return true;
    });
}

function AddResource({ onDone }) {
  const { reload } = usePortal();
  const [form, setForm] = useState(EMPTY);
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  const set = (key) => (e) => setForm({ ...form, [key]: e.target.value });

  const submit = async (e) => {
    e.preventDefault();
    const body = { title: form.title.trim(), category: form.category };
    if (form.url.trim()) body.url = form.url.trim();
    if (form.description.trim()) body.description = form.description.trim();
    const tags = parseTags(form.tags);
    if (tags.length > 0) body.tags = tags;
    if (form.pinned) body.pinned = true;
    setBusy(true);
    try {
      await api.post("resources", body);
      await reload();
      onDone(body.title);
    } catch (err) {
      setError(err);
      setBusy(false);
    }
  };

  return (
    <form className="portal-resource-form" onSubmit={submit}>
      <h2>Add a resource</h2>
      <label className="portal-field">
        {FIELDS.title.label}
        <input required maxLength={FIELDS.title.max} value={form.title} onChange={set("title")} />
        <FieldNote error={error} name="title" />
      </label>
      <label className="portal-field">
        {FIELDS.url.label}
        <input type="url" placeholder="https://" value={form.url} onChange={set("url")} />
        <FieldNote error={error} name="url" />
      </label>
      <label className="portal-field">
        {FIELDS.category.label}
        <select required value={form.category} onChange={set("category")}>
          <option value="">Choose one</option>
          {RESOURCE_CATEGORIES.map(({ value, label }) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </select>
        <FieldNote error={error} name="category" />
      </label>
      <label className="portal-field">
        {FIELDS.description.label}
        <textarea
          rows={3}
          maxLength={FIELDS.description.max}
          value={form.description}
          onChange={set("description")}
        />
        <FieldNote error={error} name="description" />
      </label>
      <label className="portal-field">
        {FIELDS.tags.label}
        <input placeholder="Separate them with commas" value={form.tags} onChange={set("tags")} />
        <FieldNote error={error} name="tags" />
      </label>
      <label className="portal-check">
        <input
          type="checkbox"
          checked={form.pinned}
          onChange={(e) => setForm({ ...form, pinned: e.target.checked })}
        />
        Pin it to the top
      </label>
      <p className="portal-resource-error" role="alert">
        {error ? errorText(error) : ""}
      </p>
      <div className="portal-resource-buttons">
        <button type="submit" className="portal-button" disabled={busy}>
          Add
        </button>
        <button type="button" className="portal-button is-outline" onClick={() => onDone(null)}>
          Cancel
        </button>
      </div>
    </form>
  );
}

export default function Resources() {
  const { data, canWrite } = usePortal();
  // The search lives in the address, like the directory's.
  const [params, setParams] = useSearchParams();
  const query = params.get("q") ?? "";
  const [by, setBy] = useState(GROUPINGS[0].id);
  const [adding, setAdding] = useState(false);
  const [added, setAdded] = useState("");

  const resources = data.resources ?? [];
  const results = findResources(resources, query);
  const groups = groupResources(results, by);
  const search = (text) => setParams(text ? { q: text } : {}, { replace: true });

  return (
    <>
      <PageTitle aside={<CountMark number={resources.length} label="links and documents" />}>
        Resources
      </PageTitle>
      <p className="portal-intro">Links and documents worth keeping.</p>

      <div className="portal-search">
        <input
          type="search"
          aria-label="Search resources"
          placeholder='Try "pitch deck"'
          value={query}
          onChange={(e) => search(e.target.value)}
        />
        {canWrite && !adding && (
          <button
            type="button"
            className="portal-button is-outline"
            onClick={() => {
              setAdding(true);
              setAdded("");
            }}
          >
            Add
          </button>
        )}
      </div>
      {!canWrite && <p className="portal-hint">Sign in with Google to add a resource.</p>}
      <output className="portal-hint portal-resource-added">{added && `Added ${added}.`}</output>

      {adding && (
        <AddResource
          onDone={(title) => {
            setAdding(false);
            if (title) setAdded(title);
          }}
        />
      )}

      <div className="portal-bar">
        <output>
          {results.length} {results.length === 1 ? "resource" : "resources"}
        </output>
        {query && (
          <button type="button" className="portal-link" onClick={() => search("")}>
            Clear
          </button>
        )}
        <fieldset className="portal-choices">
          <legend>Group by</legend>
          {GROUPINGS.map((option) => (
            <button
              key={option.id}
              type="button"
              aria-pressed={by === option.id}
              onClick={() => setBy(option.id)}
            >
              {option.label}
            </button>
          ))}
        </fieldset>
      </div>

      {groups.map(({ title, items }) => (
        <section key={title} className="portal-group">
          <h2>
            {title} <span>{items.length}</span>
          </h2>
          <ul className="portal-list">
            {items.map((resource) => (
              <ResourceItem key={resource.id} resource={resource} by={by} />
            ))}
          </ul>
        </section>
      ))}
      {results.length === 0 && (
        <p className="portal-empty">
          {resources.length === 0 ? "No resources yet." : "Nothing matches that search."}
        </p>
      )}
    </>
  );
}
