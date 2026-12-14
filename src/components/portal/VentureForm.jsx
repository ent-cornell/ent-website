import { useEffect, useId, useRef, useState } from "react";
import { api, photoUrl } from "./api";
import DeleteRecord from "./DeleteRecord";
import VentureImage from "../VentureImage";
import { usePortal } from "./PortalContext";
import { needsApprovalAgain, siteStatus } from "./siteApproval";
import { programName, sectorsOf, statusOf } from "./ventureFilters";
import { ventureNameKey } from "../../../portal-api/lib/schema.js";
import {
  MAX_SECTORS,
  PROGRAM_SUGGESTIONS,
  SECTOR_RUBRIC,
  STAGE_OPTIONS,
  VENTURE_SECTORS,
  VENTURE_STATUSES,
} from "./ventureOptions";
import { useModalDialog } from "./useModalDialog";
import { fieldMessage } from "./fieldMessages";

const TEXT_FIELDS = [
  "name",
  "tagline",
  "description",
  "location",
  "otherFounders",
  "funding",
  "lookingFor",
];
const LINKS = [
  ["website", "Website"],
  ["instagram", "Instagram"],
  ["linkedin", "LinkedIn"],
  ["deckUrl", "Pitch deck"],
];
const MAX_LOGO_BYTES = 1_500_000;
const MAX_FOUNDERS = 10;

function initialValues(venture, me) {
  const values = {
    sectors: venture ? sectorsOf(venture).filter((s) => VENTURE_SECTORS.includes(s)) : [],
    // A new venture starts active and off the public page, which names its founders: someone
    // has to choose to publish it. An edit starts from what is saved.
    status: venture ? (statusOf(venture) ?? "") : "active",
    stage: STAGE_OPTIONS.some(({ value }) => value === venture?.stage) ? venture.stage : "",
    showOnSite: Boolean(venture?.showOnSite),
    // Only an admin's form shows this box, so only an admin's change to it is ever sent.
    siteApproved: Boolean(venture?.siteApproved),
    foundedYear: venture?.foundedYear ? String(venture.foundedYear) : "",
    founderIds: venture ? (venture.founderIds ?? []) : me ? [me.id] : [],
    programs: venture?.programs ?? [],
    awards: venture?.awards ?? [],
    hiring: Boolean(venture?.hiring),
    logo: venture?.logo ?? null,
  };
  for (const key of TEXT_FIELDS) values[key] = venture?.[key] ?? "";
  for (const [key] of LINKS) values[key] = venture?.[key] ?? "";
  return values;
}

// "dishplay.ai" is saved as "https://dishplay.ai": the API only takes http(s) links.
const withScheme = (link) => {
  const text = link.trim();
  return !text || /^https?:\/\//i.test(text) ? text : `https://${text}`;
};

function toBody(values) {
  const body = {};
  for (const key of TEXT_FIELDS) body[key] = values[key].trim() || null;
  for (const [key] of LINKS) body[key] = withScheme(values[key]) || null;
  body.sectors = values.sectors;
  body.status = values.status || null;
  body.stage = values.stage || null;
  body.showOnSite = values.showOnSite;
  body.siteApproved = values.siteApproved;
  body.foundedYear = values.foundedYear ? Number(values.foundedYear) : null;
  body.founderIds = values.founderIds;
  body.programs = values.programs;
  body.awards = values.awards;
  body.hiring = values.hiring;
  body.logo = values.logo;
  return body;
}

const isEmpty = (value) =>
  value === null || value === false || value === "" || (Array.isArray(value) && !value.length);

// A new venture sends what was filled in; an edit sends only what changed.
function changes(values, original) {
  const body = toBody(values);
  const before = original ? toBody(original) : null;
  return Object.fromEntries(
    Object.entries(body).filter(([key, value]) =>
      before ? JSON.stringify(value) !== JSON.stringify(before[key]) : !isEmpty(value),
    ),
  );
}

// api.js only sends JSON, and POST /photos takes the image itself as the body.
async function uploadLogo(file) {
  const { photo } = await api.upload("photos", file);
  return photo;
}

function FieldError({ id, error }) {
  if (!error) return null;
  return (
    <span id={id} className="portal-field-error">
      {fieldMessage(error)}
    </span>
  );
}

function Field({ label, name, errors, children, hint }) {
  const id = useId();
  const error = errors[name];
  return (
    <div className="portal-form-field">
      <label htmlFor={id}>{label}</label>
      {hint && <span className="portal-form-hint">{hint}</span>}
      {children({ id, "aria-invalid": Boolean(error), "aria-describedby": `${id}-error` })}
      <FieldError id={`${id}-error`} error={error} />
    </div>
  );
}

function Group({ legend, hint, name, errors, children }) {
  return (
    <fieldset className="portal-form-field">
      <legend>{legend}</legend>
      {hint && <span className="portal-form-hint">{hint}</span>}
      {children}
      <FieldError error={errors[name]} />
    </fieldset>
  );
}

// Free tags typed in or picked from suggestions, shown as chips that can be removed.
function TagsInput({ label, tags, onChange, suggestions = [], normalize = (t) => t, max }) {
  const [text, setText] = useState("");
  const add = (value) => {
    const tag = normalize(value.trim().replace(/\s+/g, " "));
    if (!tag || tags.length >= max) return;
    if (!tags.some((t) => t.toLowerCase() === tag.toLowerCase())) onChange([...tags, tag]);
    setText("");
  };
  const open = suggestions.filter((s) => !tags.some((t) => t.toLowerCase() === s.toLowerCase()));
  return (
    <>
      {tags.length > 0 && (
        <ul className="portal-chips">
          {tags.map((tag) => (
            <li key={tag}>
              <button
                type="button"
                className="portal-chip"
                aria-pressed="true"
                aria-label={`Remove ${tag}`}
                onClick={() => onChange(tags.filter((t) => t !== tag))}
              >
                {tag} <span aria-hidden="true">&times;</span>
              </button>
            </li>
          ))}
        </ul>
      )}
      <div className="portal-form-add">
        <input
          aria-label={`Add to ${label}`}
          value={text}
          maxLength={80}
          disabled={tags.length >= max}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key !== "Enter") return;
            e.preventDefault();
            add(text);
          }}
        />
        <button
          type="button"
          className="portal-button is-outline"
          disabled={!text.trim() || tags.length >= max}
          onClick={() => add(text)}
        >
          Add
        </button>
      </div>
      {open.length > 0 && tags.length < max && (
        <ul className="portal-chips is-suggestions">
          {open.map((name) => (
            <li key={name}>
              <button type="button" className="portal-chip" onClick={() => add(name)}>
                + {name}
              </button>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

function FounderPicker({ ids, onChange }) {
  const { data, peopleById } = usePortal();
  const [text, setText] = useState("");
  const query = text.trim().toLowerCase();
  const found = query
    ? data.people
        .filter((p) => !ids.includes(p.id) && p.name.toLowerCase().includes(query))
        .slice(0, 6)
    : [];
  return (
    <>
      {ids.length > 0 && (
        <ul className="portal-chips">
          {ids.map((id) => (
            <li key={id}>
              <button
                type="button"
                className="portal-chip"
                aria-pressed="true"
                aria-label={`Remove ${peopleById.get(id)?.name ?? "this founder"}`}
                onClick={() => onChange(ids.filter((other) => other !== id))}
              >
                {peopleById.get(id)?.name ?? "Someone hidden"}{" "}
                <span aria-hidden="true">&times;</span>
              </button>
            </li>
          ))}
        </ul>
      )}
      <input
        type="search"
        aria-label="Find a brother"
        placeholder="Type a name"
        value={text}
        disabled={ids.length >= MAX_FOUNDERS}
        onChange={(e) => setText(e.target.value)}
        // Enter picks the first match instead of saving the whole form.
        onKeyDown={(e) => {
          if (e.key !== "Enter") return;
          e.preventDefault();
          if (!found.length) return;
          onChange([...ids, found[0].id]);
          setText("");
        }}
      />
      {found.length > 0 && (
        <ul className="portal-chips is-suggestions">
          {found.map((person) => (
            <li key={person.id}>
              <button
                type="button"
                className="portal-chip"
                onClick={() => {
                  onChange([...ids, person.id]);
                  setText("");
                }}
              >
                + {person.name}
              </button>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

function LogoField({ logo, onChange, onError }) {
  const [busy, setBusy] = useState(false);
  const src = photoUrl(logo);
  const pick = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    if (!["image/webp", "image/jpeg", "image/png"].includes(file.type)) {
      onError("Use a WebP, JPEG or PNG image.");
      return;
    }
    if (file.size > MAX_LOGO_BYTES) {
      onError("That image is over 1.5 MB. Try a smaller one.");
      return;
    }
    setBusy(true);
    try {
      onChange(await uploadLogo(file));
      onError(null);
    } catch (error) {
      onError(error.message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="portal-form-logo">
      <VentureImage src={src} />
      <input
        type="file"
        aria-label="Logo"
        accept="image/webp,image/jpeg,image/png"
        disabled={busy}
        onChange={pick}
      />
      {busy && <output>Uploading...</output>}
      {logo && !busy && (
        <button type="button" className="portal-link" onClick={() => onChange(null)}>
          Remove logo
        </button>
      )}
    </div>
  );
}

const FIELD_HINT = {
  version_conflict:
    "Someone saved this venture while you were editing. Save again to keep your changes.",
};

// What the form calls each field, for the list of fields someone else changed.
const FIELD_LABELS = {
  name: "Name",
  tagline: "One-liner",
  sectors: "Sectors",
  status: "Status",
  stage: "Stage",
  foundedYear: "Founded",
  founderIds: "Founders in ENT",
  otherFounders: "Other founders",
  description: "Description",
  logo: "Logo",
  programs: "Programs and accelerators",
  awards: "Awards",
  location: "Based in",
  funding: "Funding",
  hiring: "Hiring",
  lookingFor: "Looking for",
  website: "Website",
  instagram: "Instagram",
  linkedin: "LinkedIn",
  deckUrl: "Pitch deck",
  showOnSite: "Show on entcornell.com",
  siteApproved: "Approved for entcornell.com",
};

const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

/**
 * The form moved onto a newer saved venture: fields the writer hadn't touched take the saved
 * values, the ones they changed keep theirs. An admin's approval never carries over, so it is
 * only given to the venture as it is now. Returns the new values and the fields someone else
 * changed.
 */
function rebaseValues(values, original, next) {
  const rebased = {};
  const changed = [];
  for (const key of Object.keys(next)) {
    if (!same(original[key], next[key])) changed.push(key);
    rebased[key] =
      key !== "siteApproved" && !same(values[key], original[key]) ? values[key] : next[key];
  }
  return { values: rebased, changed };
}

function rebaseMessage(changed, { droppedApproval }) {
  const names = changed.map((key) => FIELD_LABELS[key] ?? key).join(", ");
  const what = names
    ? `Someone saved this venture while you were editing and changed: ${names}. The form now shows their version of the fields you hadn't changed, and keeps yours.`
    : "Someone saved this venture while you were editing. The form now shows the saved venture, with your changes kept.";
  const tick = droppedApproval
    ? " Check it as it is now and set Approved for entcornell.com again before you save."
    : " Check it and save again.";
  return what + tick;
}
const NO_LONGER_YOURS =
  "You can't change this venture any more: only its founders or an admin can. Close the form to see it as it is now.";

const NAME_TAKEN = "A venture with that name is already in the portal. Edit that one instead.";
const ADD_YOURSELF = "Add yourself as a founder to show this on entcornell.com.";
const TAKEN_OFF =
  "Unticked: only a venture's founders can show it on entcornell.com. Add yourself back to show it.";
// Where the saved venture stands on entcornell.com (siteStatus).
const SITE_STATUS = {
  shown: "Showing on entcornell.com.",
  waiting: "Waiting for an admin to check it before it shows on entcornell.com.",
  off: "Not shown on entcornell.com.",
};
const BACK_TO_ADMIN =
  "This changes the name, the founders or the logo, so once saved it goes back to an admin, who checks it before it shows on entcornell.com again.";

// The API's word for each field problem the venture rules add (portal-api/README.md, Ventures).
function ventureFieldError(field, problem) {
  if (field === "name" && problem === "already listed") return NAME_TAKEN;
  if (field === "showOnSite" && problem === "founders only") return ADD_YOURSELF;
  return problem;
}

const peopleNames = (ids, peopleById) =>
  ids.map((id) => peopleById.get(id)?.name ?? "someone hidden").join(", ");

// The question before saving founders that leave the writer out.
function HandOver({ names, busy, onConfirm, onCancel }) {
  // Focus starts on the safe choice, as in DeleteRecord.
  const keepRef = useRef(null);
  useEffect(() => keepRef.current?.focus(), []);
  return (
    <fieldset className="portal-delete is-asking portal-handover">
      <legend>You are not among the founders. Save anyway?</legend>
      <p>
        Once saved, only {names} and the portal's admins can change this venture or show it on
        entcornell.com. You won't be able to edit it.
      </p>
      <div className="portal-delete-actions">
        <button type="button" className="portal-button" disabled={busy} onClick={onConfirm}>
          {busy ? "Saving..." : "Yes, save"}
        </button>
        <button
          ref={keepRef}
          type="button"
          className="portal-button is-outline"
          disabled={busy}
          onClick={onCancel}
        >
          Keep editing
        </button>
      </div>
    </fieldset>
  );
}

/** Adds a venture, or edits one, in a panel over the page. */
export default function VentureForm({ venture, onClose, onDeleted = onClose }) {
  const { me, isAdmin, data, peopleById, reload } = usePortal();
  const ref = useRef(null);
  // What the venture looked like when the form opened, or when it last moved onto a newer save
  // (rebaseValues): an edit sends only what changed since.
  const [original, setOriginal] = useState(() => (venture ? initialValues(venture) : null));
  const [baseVersion, setBaseVersion] = useState(venture?.version);
  // Set once a save went through, so the reload before the form closes doesn't move it.
  const [closing, setClosing] = useState(false);
  const [values, setValues] = useState(() => initialValues(venture, me));
  const [errors, setErrors] = useState({});
  const [message, setMessage] = useState("");
  const [saving, setSaving] = useState(false);
  // Why "Show on entcornell.com" was unticked for the writer, and the founders they are about to
  // hand the venture to, waiting for a yes.
  const [takenOff, setTakenOff] = useState(false);
  const [handingOver, setHandingOver] = useState(false);
  const set = (key) => (value) => {
    setValues((current) => ({ ...current, [key]: value }));
    setErrors((current) => ({ ...current, [key]: undefined }));
    setHandingOver(false);
  };
  const onInput = (key) => (e) => set(key)(e.target.value);

  // The saved venture changed under the form (a refused save reloads it, as can anything else
  // that reloads the portal): move the form onto it, so what is sent, and what an admin
  // approves, is what the form shows. Done while rendering, as React suggests for state that
  // follows a prop.
  const lost = Boolean(venture) && venture.canEdit === false;
  if (venture && !closing && venture.version !== baseVersion) {
    setBaseVersion(venture.version);
    const next = initialValues(venture);
    const rebased = rebaseValues(values, original, next);
    setOriginal(next);
    setValues(rebased.values);
    setHandingOver(false);
    if (!lost) {
      // An admin's unsaved change to the approval, either way, waits for them to make it again.
      const droppedApproval = values.siteApproved !== original.siteApproved;
      setMessage(rebaseMessage(rebased.changed, { droppedApproval }));
    }
  }

  useModalDialog(ref);
  // Go to the first field with a problem, which scrolls the form to it.
  useEffect(() => {
    if (Object.values(errors).some(Boolean)) {
      ref.current?.querySelector('[aria-invalid="true"]')?.focus();
    }
  }, [errors]);

  // Admins may show any venture; anyone else only one whose founders, as the form will send
  // them, include their own profile (canShowVenture in portal-api/lib/access.js).
  const mayShow = (founderIds) => isAdmin || Boolean(me && founderIds.includes(me.id));
  const canShow = mayShow(values.founderIds);
  // A member's change to an approved venture's founders, name or other founders (but for case
  // and spacing) or logo takes its approval away (portal-api/README.md, Ventures): say so
  // before they save.
  const backToAdmin =
    !isAdmin && Boolean(venture?.siteApproved) && needsApprovalAgain(original, values);

  const setFounders = (founderIds) => {
    set("founderIds")(founderIds);
    if (values.showOnSite && !mayShow(founderIds)) {
      set("showOnSite")(false);
      setTakenOff(true);
    }
  };
  const setShowOnSite = (checked) => {
    set("showOnSite")(checked);
    if (checked) setTakenOff(false);
  };

  // Another venture in the loaded data with the same name key, which the API would refuse.
  const nameTaken = (name) => {
    const key = ventureNameKey(name);
    return data.ventures.some(
      (other) => other.id !== venture?.id && ventureNameKey(other.name) === key,
    );
  };

  const toggleSector = (sector) => {
    const chosen = values.sectors;
    if (chosen.includes(sector)) set("sectors")(chosen.filter((s) => s !== sector));
    else if (chosen.length < MAX_SECTORS) set("sectors")([...chosen, sector]);
  };

  const submit = async (e, { handOver = false } = {}) => {
    e?.preventDefault();
    const name = values.name.trim();
    if (!name) {
      setErrors({ name: "Give it a name." });
      return;
    }
    const body = changes(values, original);
    if (!Object.keys(body).length) {
      onClose();
      return;
    }
    if ("name" in body && !ventureNameKey(name)) {
      setErrors({ name: "needs a letter or a digit" });
      return;
    }
    if ("name" in body && nameTaken(name)) {
      setErrors({ name: NAME_TAKEN });
      return;
    }
    if (values.showOnSite && !canShow) {
      setErrors({ showOnSite: ADD_YOURSELF });
      return;
    }
    // Founders that leave the writer out hand the venture to them: from then on only they and
    // admins can change it. Ask first.
    const leavesMeOut =
      !isAdmin &&
      "founderIds" in body &&
      values.founderIds.length > 0 &&
      !values.founderIds.includes(me?.id);
    if (leavesMeOut && !handOver) {
      setHandingOver(true);
      return;
    }
    // The question, if it was asked, stays up showing "Saving..." until the form closes.
    setSaving(true);
    setMessage("");
    try {
      if (venture) await api.patch(`ventures/${venture.id}`, body, { version: venture.version });
      else await api.post("ventures", body);
      setClosing(true);
      await reload();
      onClose();
    } catch (error) {
      const fields = {};
      for (const [path, problem] of Object.entries(error.fields ?? {})) {
        const field = path.split(".")[0];
        fields[field] ??= ventureFieldError(field, problem);
      }
      setErrors(fields);
      setMessage(FIELD_HINT[error.code] ?? error.message);
      setHandingOver(false);
      // A newer version, or founders that changed since the form opened: load them, so a retry
      // sends the right version and the Edit buttons match who may change what.
      if (error.code === "version_conflict" || error.code === "forbidden") await reload();
    } finally {
      setSaving(false);
    }
  };

  const title = venture ? `Edit ${venture.name}` : "Add your venture";
  return (
    <dialog
      ref={ref}
      className="portal-dialog"
      aria-labelledby="portal-venture-form"
      onClose={onClose}
    >
      <form className="portal-dialog-body portal-form" onSubmit={submit} noValidate>
        <button type="button" className="portal-close" aria-label="Close" onClick={onClose}>
          &times;
        </button>
        <h2 id="portal-venture-form">{title}</h2>

        <Field label="Name" name="name" errors={errors}>
          {(props) => (
            <input
              {...props}
              required
              maxLength={120}
              value={values.name}
              onChange={onInput("name")}
            />
          )}
        </Field>
        <Field label="One-liner" name="tagline" errors={errors}>
          {(props) => (
            <input
              {...props}
              maxLength={200}
              value={values.tagline}
              onChange={onInput("tagline")}
            />
          )}
        </Field>

        <Group
          legend="Sectors"
          hint={`Up to ${MAX_SECTORS}, most important first.`}
          name="sectors"
          errors={errors}
        >
          <ul className="portal-chips">
            {VENTURE_SECTORS.map((sector) => {
              const place = values.sectors.indexOf(sector);
              return (
                <li key={sector}>
                  <button
                    type="button"
                    className="portal-chip"
                    aria-pressed={place >= 0}
                    disabled={place < 0 && values.sectors.length >= MAX_SECTORS}
                    title={SECTOR_RUBRIC[sector]}
                    onClick={() => toggleSector(sector)}
                  >
                    {place >= 0 && <span className="portal-chip-place">{place + 1}</span>}
                    {sector}
                  </button>
                </li>
              );
            })}
          </ul>
        </Group>

        <div className="portal-form-row">
          <Field label="Status" name="status" errors={errors}>
            {(props) => (
              <select {...props} value={values.status} onChange={onInput("status")}>
                <option value="">Not set</option>
                {VENTURE_STATUSES.map(({ value, label }) => (
                  <option key={value} value={value}>
                    {label}
                  </option>
                ))}
              </select>
            )}
          </Field>
          <Field label="Stage" name="stage" errors={errors}>
            {(props) => (
              <select {...props} value={values.stage} onChange={onInput("stage")}>
                <option value="">Not set</option>
                {STAGE_OPTIONS.map(({ value, label }) => (
                  <option key={value} value={value}>
                    {label}
                  </option>
                ))}
              </select>
            )}
          </Field>
          <Field label="Founded" name="foundedYear" errors={errors}>
            {(props) => (
              <input
                {...props}
                type="number"
                inputMode="numeric"
                min={1950}
                max={2100}
                placeholder="2026"
                value={values.foundedYear}
                onChange={onInput("foundedYear")}
              />
            )}
          </Field>
        </div>

        <Group legend="Founders in ENT" name="founderIds" errors={errors}>
          <FounderPicker ids={values.founderIds} onChange={setFounders} />
        </Group>
        <Field label="Other founders" name="otherFounders" errors={errors}>
          {(props) => (
            <input
              {...props}
              maxLength={200}
              value={values.otherFounders}
              onChange={onInput("otherFounders")}
            />
          )}
        </Field>

        <Field label="Description" name="description" errors={errors}>
          {(props) => (
            <textarea
              {...props}
              rows={5}
              maxLength={2000}
              value={values.description}
              onChange={onInput("description")}
            />
          )}
        </Field>

        <Group legend="Logo" name="logo" errors={errors}>
          <LogoField
            logo={values.logo}
            onChange={set("logo")}
            onError={(problem) => setErrors((current) => ({ ...current, logo: problem }))}
          />
        </Group>

        <Group legend="Programs and accelerators" name="programs" errors={errors}>
          <TagsInput
            label="programs"
            tags={values.programs}
            onChange={set("programs")}
            suggestions={PROGRAM_SUGGESTIONS}
            normalize={programName}
            max={10}
          />
        </Group>
        <Group legend="Awards" name="awards" errors={errors}>
          <TagsInput label="awards" tags={values.awards} onChange={set("awards")} max={10} />
        </Group>

        <div className="portal-form-row">
          <Field label="Based in" name="location" errors={errors}>
            {(props) => (
              <input
                {...props}
                maxLength={120}
                value={values.location}
                onChange={onInput("location")}
              />
            )}
          </Field>
          <Field label="Funding" name="funding" errors={errors}>
            {(props) => (
              <input
                {...props}
                maxLength={120}
                placeholder="Bootstrapped, pre-seed..."
                value={values.funding}
                onChange={onInput("funding")}
              />
            )}
          </Field>
        </div>

        <label className="portal-check">
          <input
            type="checkbox"
            checked={values.hiring}
            onChange={(e) => set("hiring")(e.target.checked)}
          />
          Hiring
        </label>
        <Field label="Looking for" name="lookingFor" errors={errors}>
          {(props) => (
            <textarea
              {...props}
              rows={3}
              maxLength={400}
              placeholder="A technical cofounder, first customers, advice on..."
              value={values.lookingFor}
              onChange={onInput("lookingFor")}
            />
          )}
        </Field>

        <div className="portal-form-row">
          {LINKS.map(([key, label]) => (
            <Field key={key} label={label} name={key} errors={errors}>
              {(props) => (
                <input
                  {...props}
                  inputMode="url"
                  autoComplete="url"
                  placeholder="https://"
                  value={values[key]}
                  onChange={onInput(key)}
                />
              )}
            </Field>
          ))}
        </div>

        <div className="portal-form-field portal-form-onsite">
          {venture && (
            <p className="portal-form-onsite-status">
              <strong>{SITE_STATUS[siteStatus(venture)]}</strong>
            </p>
          )}
          <label className="portal-check">
            <input
              type="checkbox"
              checked={values.showOnSite}
              // Unticking needs only the right to edit; ticking needs the writer among the founders.
              disabled={!values.showOnSite && !canShow}
              aria-invalid={Boolean(errors.showOnSite)}
              aria-describedby="portal-venture-on-site portal-venture-on-site-why portal-venture-on-site-error"
              onChange={(e) => setShowOnSite(e.target.checked)}
            />
            Show on entcornell.com
          </label>
          <span id="portal-venture-on-site" className="portal-form-hint">
            Anyone can then see it on the public Student Ventures page: its name, description,
            links, logo and the names of its founders. An admin checks a venture before it first
            shows there, and again after its name, founders or logo change. Other changes, and
            unticking it, show there within a few minutes.
          </span>
          <output id="portal-venture-on-site-why" className="portal-form-hint">
            {takenOff ? TAKEN_OFF : !canShow && !errors.showOnSite ? ADD_YOURSELF : ""}
          </output>
          <FieldError id="portal-venture-on-site-error" error={errors.showOnSite} />
          <output className="portal-form-hint portal-form-onsite-review">
            {backToAdmin ? BACK_TO_ADMIN : ""}
          </output>
          {isAdmin && (
            <>
              <label className="portal-check">
                <input
                  type="checkbox"
                  checked={values.siteApproved}
                  aria-describedby="portal-venture-approved"
                  onChange={(e) => set("siteApproved")(e.target.checked)}
                />
                Approved for entcornell.com
              </label>
              <span id="portal-venture-approved" className="portal-form-hint">
                Admins only. Ticked, the venture shows on entcornell.com for as long as "Show on
                entcornell.com" stays ticked. Unticked, it waits for an admin again.
              </span>
            </>
          )}
        </div>

        <p className="portal-error" role="alert">
          {lost ? NO_LONGER_YOURS : message}
        </p>
        {handingOver && (
          <HandOver
            names={peopleNames(values.founderIds, peopleById)}
            busy={saving}
            onConfirm={() => submit(null, { handOver: true })}
            onCancel={() => setHandingOver(false)}
          />
        )}
        <div className="portal-form-actions">
          <button type="submit" className="portal-button" disabled={saving || lost}>
            {saving ? "Saving..." : "Save"}
          </button>
          <button type="button" className="portal-button is-outline" onClick={onClose}>
            Cancel
          </button>
        </div>
        {venture && (
          <DeleteRecord
            collection="ventures"
            id={venture.id}
            label={venture.name}
            onDeleted={onDeleted}
          />
        )}
      </form>
    </dialog>
  );
}
