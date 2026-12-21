import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { SCHEMA } from "../../../portal-api/lib/schema.js";
import { api } from "./api";
import ContactEmail from "./ContactEmail";
import PageTitle from "./PageTitle";
import { toPerson } from "./people";
import PersonDetails, { Avatar } from "./PersonDetails";
import { usePortal } from "./PortalContext";
import { fieldMessage } from "./fieldMessages";
import { IMAGE_ACCEPT, prepareImage } from "./imageUpload";
import SharedPassword from "./SharedPassword";
import SiteProfile from "./SiteProfile";
import { errorText, useLoad } from "./useLoad";

const FIELDS = SCHEMA.people.fields;

// The profile form, in groups. Email, NetID, photo, positions and the big are left to admins
// and to the pages that own them.
const GROUPS = [
  [
    "About you",
    [
      "name",
      "status",
      "pledgeClass",
      "gradYear",
      "majors",
      "minors",
      "college",
      "hometown",
      "location",
    ],
  ],
  ["Work", ["headline", "currentTitle", "currentCompany", "industries", "skills"]],
  ["Getting in touch", ["bio", "askMeAbout", "lookingFor", "openTo", "linkedin", "website"]],
  ["Outside class", ["interests", "involvement", "hobbies"]],
];
const KEYS = GROUPS.flatMap(([, keys]) => keys);

// What the form shows for a field: text, or a list for "Open to".
function toForm(person) {
  const values = {};
  for (const key of KEYS) {
    const value = person[key];
    const { type } = FIELDS[key];
    if (type === "enumList") values[key] = value ?? [];
    else if (type === "tags") values[key] = (value ?? []).join(", ");
    else values[key] = value == null ? "" : String(value);
  }
  return values;
}

// What the API takes for a field. Empty text clears it: the API turns "" into null.
function toValue(key, value) {
  const { type } = FIELDS[key];
  if (type === "tags") {
    return [...new Set(value.split(",").map((tag) => tag.trim()))].filter(Boolean);
  }
  if (type === "year") return value.trim() ? Number(value) : null;
  return value;
}

function Field({ name, value, error, enriched, onChange }) {
  const spec = FIELDS[name];
  const id = `profile-${name}`;
  const hints = [
    spec.type === "tags" && "Separate with commas.",
    enriched && "Filled in from public sources. Check it.",
  ].filter(Boolean);
  const described = [hints.length && `${id}-hint`, error && `${id}-error`].filter(Boolean);
  const common = {
    id,
    name,
    "aria-describedby": described.join(" ") || undefined,
    "aria-invalid": error ? true : undefined,
  };

  if (spec.type === "enumList") {
    return (
      <fieldset className="portal-checks" aria-describedby={error ? `${id}-error` : undefined}>
        <legend>{spec.label}</legend>
        {spec.options.map((option) => (
          <label key={option.value} className="portal-check">
            <input
              type="checkbox"
              checked={value.includes(option.value)}
              onChange={(e) =>
                onChange(
                  e.target.checked
                    ? [...value, option.value]
                    : value.filter((v) => v !== option.value),
                )
              }
            />
            {option.label}
          </label>
        ))}
        {error && (
          <span id={`${id}-error`} className="portal-error">
            {error}
          </span>
        )}
      </fieldset>
    );
  }

  let control;
  if (spec.type === "enum") {
    control = (
      <select {...common} value={value} onChange={(e) => onChange(e.target.value)}>
        {spec.options.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>
    );
  } else if (spec.type === "text") {
    control = (
      <textarea
        {...common}
        rows={3}
        maxLength={spec.max}
        value={value}
        onChange={(e) => onChange(e.target.value)}
      />
    );
  } else {
    const type = spec.type === "url" ? "url" : spec.type === "year" ? "number" : "text";
    control = (
      <input
        {...common}
        type={type}
        inputMode={spec.type === "year" ? "numeric" : undefined}
        min={spec.type === "year" ? 1950 : undefined}
        max={spec.type === "year" ? 2100 : undefined}
        maxLength={spec.max}
        required={spec.required}
        value={value}
        onChange={(e) => onChange(e.target.value)}
      />
    );
  }
  return (
    <div className="portal-field">
      <label htmlFor={id}>{spec.label}</label>
      {control}
      {hints.length > 0 && <small id={`${id}-hint`}>{hints.join(" ")}</small>}
      {error && (
        <span id={`${id}-error`} className="portal-error">
          {error}
        </span>
      )}
    </div>
  );
}

/** Adds a profile (no `person`) or edits one, sending only what changed. */
function ProfileForm({ person, start, onSaved, onCancel }) {
  const [base, setBase] = useState(person);
  const [initial] = useState(() => toForm(person ?? start));
  const [values, setValues] = useState(initial);
  const [error, setError] = useState("");
  const [fieldErrors, setFieldErrors] = useState({});
  const [saving, setSaving] = useState(false);
  const formRef = useRef(null);
  const enriched = new Set(base?.enrichedFields ?? []);

  // A problem with a field can be far up a long form: go to the first one, which scrolls to it.
  useEffect(() => {
    if (Object.values(fieldErrors).some(Boolean)) {
      formRef.current?.querySelector('[aria-invalid="true"]')?.focus();
    }
  }, [fieldErrors]);

  const submit = async (e) => {
    e.preventDefault();
    if (!values.name.trim()) {
      setError("Add your name.");
      setFieldErrors({ name: "Add your name." });
      return;
    }
    const same = (key) =>
      JSON.stringify(toValue(key, values[key])) === JSON.stringify(toValue(key, initial[key]));
    const keys = base ? KEYS.filter((key) => !same(key)) : KEYS;
    if (base && keys.length === 0) {
      onCancel();
      return;
    }
    const body = Object.fromEntries(keys.map((key) => [key, toValue(key, values[key])]));
    setSaving(true);
    setError("");
    setFieldErrors({});
    try {
      onSaved(
        base
          ? await api.patch("me/profile", body, { version: base.version })
          : await api.post("me/profile", body),
      );
    } catch (err) {
      if (err.code === "version_conflict") {
        // Saved somewhere else meanwhile: keep what was typed, on top of the newest version.
        const fresh = await api.get("me").catch(() => null);
        if (fresh?.person) setBase(fresh.person);
        setError(
          "Your profile changed somewhere else while you were editing. Check it and save again.",
        );
      } else if (err.code === "conflict" && !base) {
        // Another tab added the profile first.
        const fresh = await api.get("me").catch(() => null);
        if (fresh?.person) onSaved(fresh);
        else setError(errorText(err));
      } else {
        setError(errorText(err));
        setFieldErrors(err.fields ?? {});
      }
    } finally {
      setSaving(false);
    }
  };

  return (
    <form ref={formRef} className="portal-form" onSubmit={submit} noValidate>
      {GROUPS.map(([legend, keys]) => (
        <fieldset key={legend}>
          <legend>{legend}</legend>
          {keys.map((key) => (
            <Field
              key={key}
              name={key}
              value={values[key]}
              error={fieldMessage(fieldErrors[key])}
              enriched={enriched.has(key)}
              onChange={(value) => setValues((current) => ({ ...current, [key]: value }))}
            />
          ))}
        </fieldset>
      ))}
      {error && (
        <p className="portal-error" role="alert">
          {error}
        </p>
      )}
      <div className="portal-actions">
        <button type="submit" className="portal-button" disabled={saving}>
          {saving ? "Saving..." : base ? "Save changes" : "Add my profile"}
        </button>
        {base && (
          <button
            type="button"
            className="portal-button is-outline"
            disabled={saving}
            onClick={onCancel}
          >
            Cancel
          </button>
        )}
      </div>
    </form>
  );
}

/** The member's own photo: pick an image, see it, then save it to the profile. */
function PhotoField({ person, onSaved, onRefresh }) {
  const [file, setFile] = useState(null);
  const [preview, setPreview] = useState(null);
  // The picked image once uploaded ("upload:<id>"), so saving again doesn't send it twice.
  const [uploaded, setUploaded] = useState(null);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState(false);
  const [busy, setBusy] = useState(false);
  const id = useId();

  const reset = () => {
    setFile(null);
    setPreview(null);
    setUploaded(null);
    setError("");
    setSaved(false);
  };

  const pick = async (e) => {
    const chosen = e.target.files?.[0];
    e.target.value = "";
    if (!chosen) return;
    reset();
    let picked;
    try {
      picked = await prepareImage(chosen);
    } catch (err) {
      setError(err.message);
      return;
    }
    setFile(picked);
    const reader = new FileReader();
    reader.onload = () => setPreview(reader.result);
    reader.readAsDataURL(picked);
  };

  const save = async () => {
    setBusy(true);
    setError("");
    try {
      const photo = uploaded ?? (await api.upload("photos", file)).photo;
      setUploaded(photo);
      const result = await api.patch("me/profile", { photo }, { version: person.version });
      reset();
      setSaved(true);
      onSaved(result);
    } catch (err) {
      if (err.code === "version_conflict") {
        // Saved somewhere else meanwhile: take the newest version and keep the picked photo.
        const fresh = await api.get("me").catch(() => null);
        if (fresh?.person) onRefresh(fresh);
        setError("Your profile changed somewhere else. Save again to use this photo.");
      } else {
        setError(err.fields?.photo ?? errorText(err));
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="portal-photo" aria-labelledby={`${id}-heading`}>
      <h3 id={`${id}-heading`}>Photo</h3>
      {preview && (
        <img className="portal-photo-preview" src={preview} alt="Preview, not saved yet" />
      )}
      <label htmlFor={`${id}-file`}>{person.photo ? "Change your photo" : "Add a photo"}</label>
      <input
        id={`${id}-file`}
        type="file"
        accept={IMAGE_ACCEPT}
        disabled={busy}
        aria-describedby={[`${id}-hint`, error && `${id}-error`].filter(Boolean).join(" ")}
        aria-invalid={error ? true : undefined}
        onChange={pick}
      />
      <small id={`${id}-hint`}>
        Any photo, from a phone too. Big photos are made smaller first.
      </small>
      {file && (
        <div className="portal-photo-actions">
          <button type="button" className="portal-button" disabled={busy} onClick={save}>
            {busy ? "Saving..." : "Save photo"}
          </button>
          <button
            type="button"
            className="portal-button is-outline"
            disabled={busy}
            onClick={reset}
          >
            Cancel
          </button>
        </div>
      )}
      {saved && <output className="portal-box">Your photo is saved.</output>}
      {error && (
        <p id={`${id}-error`} className="portal-error" role="alert">
          {error}
        </p>
      )}
    </section>
  );
}

// Where the rest of a member's own things are, for whoever looks for them here.
const TO_ACCOUNT = (
  <p className="portal-to-account">
    To sign out or change the Google account you sign in with, go to{" "}
    <Link to="/portal/account">Account</Link>.
  </p>
);

// A member signed in with Google: their own profile, from GET /me.
function MemberProfile() {
  const { data, reload } = usePortal();
  const { value: me, error: loadError, set: setMe } = useLoad("me");
  const [editing, setEditing] = useState(false);
  const [notice, setNotice] = useState("");
  const id = useId();

  // The form and the profile take each other's place and both are long: each opens at its top,
  // where the notice is, with the focus there too. In an effect, so a save that answers once the
  // member is on another page doesn't move that one.
  const [swaps, setSwaps] = useState(0);
  const first = useRef(null);
  useLayoutEffect(() => {
    if (!swaps) return;
    window.scrollTo(0, 0);
    first.current?.focus({ preventScroll: true });
  }, [swaps]);

  if (loadError) {
    return (
      <p className="portal-error" role="alert">
        {errorText(loadError)}
      </p>
    );
  }
  if (!me) return <p className="portal-intro">Loading your profile...</p>;

  const refresh = (result) =>
    setMe((current) => ({ account: result.account ?? current.account, person: result.person }));
  // Each change also refreshes the directory, so it shows the new profile too. What the notice
  // said was about an earlier one.
  const changed = (result) => {
    refresh(result);
    setNotice("");
    reload();
  };
  const edit = (open, message = "") => {
    setEditing(open);
    setNotice(message);
    setSwaps((count) => count + 1);
  };
  const confirm = async () => {
    try {
      changed(await api.post("me/review"));
      setNotice("Thanks. Your profile is confirmed.");
    } catch (error) {
      setNotice(errorText(error));
    }
  };

  const { account, person } = me;
  if (!person) {
    return (
      <>
        <p className="portal-intro">
          You don't have a profile yet. Add one so brothers can find you.
        </p>
        <ProfileForm
          start={{
            name: account?.name ?? "",
            status: "new_member",
            pledgeClass: account?.invitePledgeClass ?? "",
          }}
          onSaved={(result) => {
            changed(result);
            edit(false, "Your profile is in the directory.");
          }}
          onCancel={() => {}}
        />
        {TO_ACCOUNT}
      </>
    );
  }

  const enriched = person.enrichedFields ?? [];
  const shown = toPerson(person, data);
  return (
    <>
      {notice && <output className="portal-box">{notice}</output>}
      {enriched.length > 0 && !editing && (
        <div className="portal-box">
          <p>
            We filled in some of your profile from public sources:{" "}
            {enriched.map((key) => FIELDS[key]?.label ?? key).join(", ")}. Check it and fix anything
            that's off.
          </p>
          <div className="portal-actions">
            <button type="button" className="portal-button" onClick={confirm}>
              It all looks right
            </button>
            <button type="button" className="portal-button is-outline" onClick={() => edit(true)}>
              Fix something
            </button>
          </div>
        </div>
      )}
      {editing ? (
        <>
          <p ref={first} tabIndex={-1} className="portal-intro">
            Your photo, contact email and card on entcornell.com aren't in this form. Save or cancel
            to get back to them.
          </p>
          <ProfileForm
            person={person}
            onSaved={(result) => {
              changed(result);
              edit(false, "Saved.");
            }}
            onCancel={() => edit(false)}
          />
        </>
      ) : (
        <div className="portal-profile">
          <div className="portal-person-head">
            <Avatar person={shown} />
            <div>
              <h2>{shown.name}</h2>
              <button
                ref={first}
                type="button"
                className="portal-button"
                onClick={() => edit(true)}
              >
                Edit profile
              </button>
            </div>
          </div>
          <PhotoField person={person} onSaved={changed} onRefresh={refresh} />
          <section aria-labelledby={`${id}-details`}>
            <h3 id={`${id}-details`}>Your details</h3>
            <p className="portal-site-what">
              What brothers see when they open your profile. Change it with Edit profile. Ventures
              have their own tab, and admins set e-board roles.
            </p>
            {/* No button to email themselves: their address is under Contact email. */}
            <PersonDetails person={{ ...shown, email: null }} record={person} />
          </section>
          <ContactEmail person={person} onSaved={changed} onRefresh={refresh} />
          <SiteProfile person={person} onSaved={changed} onRefresh={refresh} />
          {TO_ACCOUNT}
        </div>
      )}
    </>
  );
}

/** The member's own profile: everything they can change about themselves, in one place. */
export default function Profile() {
  const { session } = usePortal();
  return (
    <>
      <PageTitle>Profile</PageTitle>
      {session.kind === "account" ? <MemberProfile /> : <SharedPassword />}
    </>
  );
}
