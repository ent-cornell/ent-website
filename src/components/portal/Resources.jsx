import { useEffect, useRef, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { RESOURCE_CATEGORIES, SCHEMA, optionLabel } from "../../../portal-api/lib/schema.js";
import { api, linkHref } from "./api";
import CountMark from "./CountMark";
import DeleteRecord from "./DeleteRecord";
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
  // Tags that differ only in case ("NME", "nme") are one group, named as it is first spelled.
  const tags = new Map();
  for (const r of resources) {
    for (const tag of r.tags ?? []) {
      const group = tags.get(tag.toLowerCase()) ?? { title: tag, items: [] };
      if (!group.items.includes(r)) group.items.push(r);
      tags.set(tag.toLowerCase(), group);
    }
  }
  const groups = [...tags.values()]
    .sort((a, b) => b.items.length - a.items.length || a.title.localeCompare(b.title))
    .map(({ title, items }) => ({ title, items: items.sort(byPin) }));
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

function ResourceItem({ resource, by, onEdit }) {
  const url = linkHref(resource.url);
  const host = url && hostOf(url);
  return (
    <li className="portal-resource">
      <h3>
        {url ? (
          <a href={url} target="_blank" rel="noopener noreferrer">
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
      {onEdit && (
        <button
          type="button"
          className="portal-link portal-edit"
          aria-label={`Edit ${resource.title}`}
          onClick={(e) => onEdit(resource, e.currentTarget)}
        >
          Edit
        </button>
      )}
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

function toForm(resource) {
  return {
    title: resource.title ?? "",
    url: resource.url ?? "",
    category: resource.category ?? "",
    description: resource.description ?? "",
    tags: (resource.tags ?? []).join(", "),
    pinned: Boolean(resource.pinned),
  };
}

// What the API takes; an emptied field is null, so an edit clears it.
function toBody(form) {
  return {
    title: form.title.trim(),
    url: form.url.trim() || null,
    category: form.category,
    description: form.description.trim() || null,
    tags: parseTags(form.tags),
    pinned: form.pinned,
  };
}

const isEmpty = (value) =>
  value === null || value === false || (Array.isArray(value) && value.length === 0);

// A new resource sends what was filled in; an edit sends only what changed since it opened.
function changes(form, original) {
  const before = original && toBody(original);
  return Object.fromEntries(
    Object.entries(toBody(form)).filter(([key, value]) =>
      before ? JSON.stringify(value) !== JSON.stringify(before[key]) : !isEmpty(value),
    ),
  );
}

const CONFLICT =
  "Someone saved this resource while you were editing. Save again to keep your changes.";

/** Adds a resource, or edits the one it is given. */
function ResourceForm({ resource, onDone }) {
  const { reload } = usePortal();
  // What the resource looked like when the form opened.
  const [original] = useState(() => (resource ? toForm(resource) : null));
  const [form, setForm] = useState(() => original ?? EMPTY);
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  const first = useRef(null);
  const set = (key) => (e) => setForm({ ...form, [key]: e.target.value });

  // The form opens above the list: focus moves to it, which also scrolls it into view.
  useEffect(() => {
    first.current?.focus();
  }, []);

  const submit = async (e) => {
    e.preventDefault();
    const body = changes(form, original);
    if (resource && Object.keys(body).length === 0) {
      onDone(null);
      return;
    }
    setBusy(true);
    try {
      if (resource) {
        await api.patch(`resources/${resource.id}`, body, { version: resource.version });
      } else {
        await api.post("resources", body);
      }
      await reload();
      onDone(`${resource ? "Saved" : "Added"} ${form.title.trim()}.`);
    } catch (err) {
      // The newest version comes back with the data, and what was typed stays.
      if (err.code === "version_conflict") await reload();
      setError(err);
      setBusy(false);
    }
  };

  return (
    <form className="portal-resource-form" onSubmit={submit}>
      <h2>{resource ? `Edit ${resource.title}` : "Add a resource"}</h2>
      <label className="portal-field">
        {FIELDS.title.label}
        <input
          ref={first}
          required
          maxLength={FIELDS.title.max}
          value={form.title}
          onChange={set("title")}
        />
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
        {error ? (error.code === "version_conflict" ? CONFLICT : errorText(error)) : ""}
      </p>
      <div className="portal-resource-buttons">
        <button type="submit" className="portal-button" disabled={busy}>
          {resource ? "Save" : "Add"}
        </button>
        <button type="button" className="portal-button is-outline" onClick={() => onDone(null)}>
          Cancel
        </button>
      </div>
      {resource && (
        <DeleteRecord
          collection="resources"
          id={resource.id}
          label={resource.title}
          onDeleted={() => onDone(`Deleted ${resource.title}.`)}
        />
      )}
    </form>
  );
}

export default function Resources() {
  const { data, canWrite } = usePortal();
  // The search lives in the address, like the directory's.
  const [params, setParams] = useSearchParams();
  const query = params.get("q") ?? "";
  const [by, setBy] = useState(GROUPINGS[0].id);
  // null, "new" for the add form, or the id of the resource being edited.
  const [form, setForm] = useState(null);
  const [notice, setNotice] = useState("");

  const resources = data.resources ?? [];
  const results = findResources(resources, query);
  const groups = groupResources(results, by);
  const search = (text) => setParams(text ? { q: text } : {}, { replace: true });
  // An edit reads the resource from the data each time, so a reload brings its newest version.
  const editing = form && form !== "new" ? resources.find((r) => r.id === form) : null;
  // The button that opened the form (an Edit, or Add) takes focus back when the form closes,
  // which also brings the list back to where it was. Add, gone while its form is open, comes
  // back as a new button, and so does focus when the resource edited was deleted.
  const openerRef = useRef(null);
  const addRef = useRef(null);
  const open = (next, opener) => {
    openerRef.current = opener ?? null;
    setForm(next);
    setNotice("");
  };
  useEffect(() => {
    if (form || !openerRef.current) return;
    const back = openerRef.current.isConnected ? openerRef.current : addRef.current;
    openerRef.current = null;
    back?.focus();
  }, [form]);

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
        {canWrite && form !== "new" && (
          <button
            ref={addRef}
            type="button"
            className="portal-button is-outline"
            onClick={(e) => open("new", e.currentTarget)}
          >
            Add
          </button>
        )}
      </div>
      {!canWrite && <p className="portal-hint">Sign in with Google to add a resource.</p>}
      <output className="portal-hint portal-resource-added">{notice}</output>

      {(form === "new" || editing) && (
        <ResourceForm
          key={form}
          resource={editing}
          onDone={(message) => {
            setForm(null);
            if (message) setNotice(message);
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
              <ResourceItem
                key={resource.id}
                resource={resource}
                by={by}
                onEdit={canWrite ? (r, button) => open(r.id, button) : null}
              />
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
