import { useEffect, useId, useRef, useState } from "react";
import { SCHEMA } from "../../../portal-api/lib/schema.js";
import { api, waitMessage } from "./api";
import DeleteRecord from "./DeleteRecord";
import { usePortal } from "./PortalContext";
import { useModalDialog } from "./useModalDialog";
import { fieldMessage } from "./fieldMessages";

// The fields each form asks for, in order. Labels, limits and options come from the API's own
// schema, so the form and the server never disagree.
const FORMS = {
  contacts: {
    title: "Add a professional",
    submit: "Add",
    noun: "professional",
    name: (record) => record.name,
    fields: [
      "name",
      "title",
      "organization",
      "category",
      "warmth",
      "email",
      "linkedin",
      "website",
      "location",
      "tags",
      "canHelpWith",
      "notes",
      "ownerIds",
      "doNotContact",
    ],
  },
  interactions: {
    title: "Log an interaction",
    submit: "Log it",
    noun: "interaction",
    name: (record) => record.title,
    fields: [
      "date",
      "type",
      "title",
      "organization",
      "contactIds",
      "personIds",
      "summary",
      "outcome",
      "links",
    ],
  },
};

const HINTS = {
  tags: "Industries and topics, separated by commas.",
  links: "One link per line.",
  notes: "Only members signed in with Google see notes.",
  email: "Only members signed in with Google see emails.",
};

const NOUNS = { people: "brother", contacts: "professional" };

const byName = (a, b) => a.name.localeCompare(b.name);

const splitList = (text, pattern) => {
  const seen = new Set();
  return text
    .split(pattern)
    .map((item) => item.trim())
    .filter((item) => {
      const key = item.toLowerCase();
      if (!item || seen.has(key)) return false;
      seen.add(key);
      return true;
    });
};

/** What a field holds in the form: lists as text, anything missing as empty. */
function formValue(spec, value) {
  if (spec.type === "refs") return value ?? [];
  if (spec.type === "bool") return Boolean(value);
  if (spec.type === "tags") return (value ?? []).join(", ");
  if (spec.type === "urls") return (value ?? []).join("\n");
  return value == null ? "" : String(value);
}

/** What the API takes for a field. An emptied field is null, so an edit clears it. */
function apiValue(spec, value) {
  if (spec.type === "refs" || spec.type === "bool") return value;
  if (spec.type === "tags") return splitList(value, ",");
  if (spec.type === "urls") return splitList(value, /\s+/);
  return value.trim() || null;
}

const isEmpty = (value) =>
  value === null || value === false || (Array.isArray(value) && value.length === 0);

/** A new record sends what was filled in; an edit sends only what changed since it opened. */
function toBody(specs, values, original) {
  const body = {};
  for (const [name, spec] of Object.entries(specs)) {
    const value = apiValue(spec, values[name]);
    const same = original
      ? JSON.stringify(value) === JSON.stringify(apiValue(spec, original[name]))
      : isEmpty(value);
    if (!same) body[name] = value;
  }
  return body;
}

// "links.1" is the links field's problem.
function fieldErrors(error) {
  const fields = {};
  for (const [path, problem] of Object.entries(error?.fields ?? {})) {
    fields[path.split(".")[0]] ??= problem;
  }
  return fields;
}

function errorMessage(error, noun) {
  if (error.code === "version_conflict") {
    return `Someone saved this ${noun} while you were editing. Save again to keep your changes.`;
  }
  if (error.code === "rate_limited") return waitMessage(error);
  if (error.code === "sign_in_required") return "Sign in with Google to add to the network.";
  if (error.fields) return "Check the fields marked below.";
  return error.message;
}

/** Chosen people or professionals as chips, and a list to add one more. */
function Picker({ label, value, options, noun, max, onChange, describedBy }) {
  const chosen = value.map((id) => options.find((option) => option.id === id)).filter(Boolean);
  const rest = options.filter((option) => !value.includes(option.id));
  return (
    <fieldset className="portal-picker" aria-describedby={describedBy}>
      <legend>{label}</legend>
      {chosen.length > 0 && (
        <ul className="portal-picked">
          {chosen.map((option) => (
            <li key={option.id}>
              {option.name}
              <button
                type="button"
                aria-label={`Remove ${option.name}`}
                onClick={() => onChange(value.filter((id) => id !== option.id))}
              >
                &times;
              </button>
            </li>
          ))}
        </ul>
      )}
      <select
        aria-label={`Add a ${noun}`}
        value=""
        disabled={value.length >= max || rest.length === 0}
        onChange={(e) => e.target.value && onChange([...value, e.target.value])}
      >
        <option value="">Add a {noun}</option>
        {rest.map((option) => (
          <option key={option.id} value={option.id}>
            {option.name}
          </option>
        ))}
      </select>
    </fieldset>
  );
}

function Field({ id, name, spec, value, error, options, onChange }) {
  const hint = HINTS[name];
  const describedBy = [hint && `${id}-hint`, error && `${id}-error`].filter(Boolean).join(" ");
  const notes = (
    <>
      {hint && (
        <span id={`${id}-hint`} className="portal-form-hint">
          {hint}
        </span>
      )}
      {error && (
        <span id={`${id}-error`} className="portal-form-error">
          {error}
        </span>
      )}
    </>
  );

  if (spec.type === "refs") {
    return (
      <div className="portal-form-field">
        <Picker
          label={spec.label}
          value={value}
          options={options}
          noun={NOUNS[spec.of]}
          max={spec.maxItems}
          describedBy={describedBy || undefined}
          onChange={onChange}
        />
        {notes}
      </div>
    );
  }
  if (spec.type === "bool") {
    return (
      <div className="portal-form-field">
        <label className="portal-check">
          <input type="checkbox" checked={value} onChange={(e) => onChange(e.target.checked)} />
          {spec.label}
        </label>
        {notes}
      </div>
    );
  }

  const common = {
    id,
    value,
    required: spec.required,
    "aria-describedby": describedBy || undefined,
    "aria-invalid": error ? true : undefined,
    onChange: (e) => onChange(e.target.value),
  };
  let control;
  if (spec.type === "enum") {
    control = (
      <select {...common}>
        <option value="">Choose</option>
        {spec.options.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>
    );
  } else if (spec.type === "text" || spec.type === "urls") {
    control = <textarea {...common} rows={3} maxLength={spec.max} />;
  } else {
    const types = { email: "email", url: "url", date: "date" };
    control = <input {...common} type={types[spec.type] ?? "text"} maxLength={spec.max} />;
  }
  return (
    <div className="portal-form-field">
      <label htmlFor={id}>
        {spec.label}
        {spec.required && <span className="portal-form-required"> (required)</span>}
      </label>
      {control}
      {notes}
    </div>
  );
}

/**
 * A side panel that adds a professional (`collection` "contacts") or logs an interaction
 * ("interactions"), or edits one when given its `record`. `start` fills in a new record's fields
 * ahead, such as the professional it is about.
 */
export default function RecordForm({
  collection,
  record,
  start = {},
  onClose,
  onSaved,
  onDeleted,
}) {
  const { data, reload } = usePortal();
  const form = FORMS[collection];
  const specs = Object.fromEntries(
    form.fields.map((name) => [name, SCHEMA[collection].fields[name]]),
  );
  // What the record looked like when the form opened: an edit sends only what changed since,
  // so saving again after someone else's save keeps their changes too.
  const [original] = useState(() =>
    record
      ? Object.fromEntries(
          Object.entries(specs).map(([name, spec]) => [name, formValue(spec, record[name])]),
        )
      : null,
  );
  const [values, setValues] = useState(
    () =>
      original ??
      Object.fromEntries(
        Object.entries(specs).map(([name, spec]) => [name, formValue(spec, start[name])]),
      ),
  );
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  const ref = useRef(null);
  const id = useId();

  useModalDialog(ref);
  // Go to the first field with a problem, which scrolls the form to it.
  useEffect(() => {
    if (error?.fields) ref.current?.querySelector('[aria-invalid="true"]')?.focus();
  }, [error]);

  const options = {
    people: [...data.people].sort(byName),
    contacts: [...data.contacts].sort(byName),
  };

  const submit = async (e) => {
    e.preventDefault();
    const body = toBody(specs, values, original);
    if (record && Object.keys(body).length === 0) {
      onClose();
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const { item } = record
        ? await api.patch(`${collection}/${record.id}`, body, { version: record.version })
        : await api.post(collection, body);
      await reload();
      onSaved(item);
    } catch (problem) {
      // The newest version comes back with the data, and what was typed stays.
      if (problem.code === "version_conflict") await reload();
      setError(problem);
      setBusy(false);
    }
  };

  const errors = fieldErrors(error);
  const title = record ? `Edit ${form.name(record)}` : form.title;
  return (
    <dialog
      ref={ref}
      className="portal-dialog portal-form-dialog"
      aria-labelledby={`${id}-heading`}
      onClose={onClose}
    >
      {/* The API checks the fields and the form says what's wrong under each, as the venture
          form does, instead of the browser's bubble, which goes away on its own. */}
      <form className="portal-dialog-body portal-form" onSubmit={submit} noValidate>
        <button type="button" className="portal-close" aria-label="Close" onClick={onClose}>
          &times;
        </button>
        <h2 id={`${id}-heading`}>{title}</h2>
        {Object.entries(specs).map(([name, spec]) => (
          <Field
            key={name}
            id={`${id}-${name}`}
            name={name}
            spec={spec}
            value={values[name]}
            error={fieldMessage(errors[name])}
            options={options[spec.of]}
            onChange={(value) => setValues((current) => ({ ...current, [name]: value }))}
          />
        ))}
        <p className="portal-form-problem" role="alert">
          {error && errorMessage(error, form.noun)}
        </p>
        <div className="portal-form-actions">
          <button type="submit" className="portal-button" disabled={busy}>
            {busy ? "Saving..." : record ? "Save" : form.submit}
          </button>
          <button type="button" className="portal-button is-outline" onClick={onClose}>
            Cancel
          </button>
        </div>
        {record && (
          <DeleteRecord
            collection={collection}
            id={record.id}
            label={form.name(record)}
            onDeleted={onDeleted}
          />
        )}
      </form>
    </dialog>
  );
}
