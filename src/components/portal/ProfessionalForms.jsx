import { useEffect, useId, useRef, useState } from "react";
import { SCHEMA } from "../../../portal-api/lib/schema.js";
import { api, waitMessage } from "./api";
import { usePortal } from "./PortalContext";

// The fields each form asks for, in order. Labels, limits and options come from the API's own
// schema, so the form and the server never disagree.
const FORMS = {
  contacts: {
    title: "Add a professional",
    submit: "Add",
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

function emptyValue(spec) {
  if (spec.type === "refs") return [];
  if (spec.type === "bool") return false;
  return "";
}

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

/** What the form sends: empty fields are left out, lists are split. */
function toBody(fields, values) {
  const body = {};
  for (const [name, spec] of Object.entries(fields)) {
    const value = values[name];
    let out;
    if (spec.type === "refs") out = value.length > 0 ? value : undefined;
    else if (spec.type === "bool") out = value || undefined;
    else if (spec.type === "tags") out = splitList(value, ",");
    else if (spec.type === "urls") out = splitList(value, /\s+/);
    else out = value.trim() || undefined;
    if (Array.isArray(out) && out.length === 0) out = undefined;
    if (out !== undefined) body[name] = out;
  }
  return body;
}

function errorMessage(error) {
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
 * ("interactions"). `start` fills in fields ahead, such as the professional it is about.
 */
export default function RecordForm({ collection, start = {}, onClose, onSaved }) {
  const { data, reload } = usePortal();
  const form = FORMS[collection];
  const specs = Object.fromEntries(
    form.fields.map((name) => [name, SCHEMA[collection].fields[name]]),
  );
  const [values, setValues] = useState(() =>
    Object.fromEntries(
      Object.entries(specs).map(([name, spec]) => [name, start[name] ?? emptyValue(spec)]),
    ),
  );
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  const ref = useRef(null);
  const id = useId();

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog.open) dialog.showModal();
  }, []);

  const options = {
    people: [...data.people].sort(byName),
    contacts: [...data.contacts].sort(byName),
  };

  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const { item } = await api.post(collection, toBody(specs, values));
      await reload();
      onSaved(item);
    } catch (problem) {
      setError(problem);
      setBusy(false);
    }
  };

  return (
    <dialog
      ref={ref}
      className="portal-dialog portal-form-dialog"
      aria-labelledby={`${id}-heading`}
      onClose={onClose}
    >
      <form className="portal-dialog-body portal-form" onSubmit={submit}>
        <button type="button" className="portal-close" aria-label="Close" onClick={onClose}>
          &times;
        </button>
        <h2 id={`${id}-heading`}>{form.title}</h2>
        {Object.entries(specs).map(([name, spec]) => (
          <Field
            key={name}
            id={`${id}-${name}`}
            name={name}
            spec={spec}
            value={values[name]}
            error={error?.fields?.[name]}
            options={options[spec.of]}
            onChange={(value) => setValues((current) => ({ ...current, [name]: value }))}
          />
        ))}
        <p className="portal-form-problem" role="alert">
          {error && errorMessage(error)}
        </p>
        <div className="portal-form-actions">
          <button type="submit" className="portal-button" disabled={busy}>
            {busy ? "Saving..." : form.submit}
          </button>
          <button type="button" className="portal-button is-outline" onClick={onClose}>
            Cancel
          </button>
        </div>
      </form>
    </dialog>
  );
}
