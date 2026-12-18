import { useCallback, useEffect, useId, useRef, useState } from "react";
import { SCHEMA } from "../../../portal-api/lib/schema.js";
import { ContactEmail, SignInAccount } from "./AccountSettings";
import { api, waitMessage } from "./api";
import GoogleSignIn from "./GoogleSignIn";
import { useGoogleSignIn, useInvite } from "./invite";
import InviteNote from "./InviteNote";
import PageTitle from "./PageTitle";
import { toPerson } from "./people";
import PersonDetails, { Avatar } from "./PersonDetails";
import { usePortal } from "./PortalContext";
import { fieldMessage } from "./fieldMessages";
import { IMAGE_ACCEPT, prepareImage } from "./imageUpload";
import SiteProfile from "./SiteProfile";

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

const mailTo = (subject, body) =>
  `mailto:ent.cornell@gmail.com?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;

const messageFor = (error) => (error.code === "rate_limited" ? waitMessage(error) : error.message);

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
        else setError(messageFor(err));
      } else {
        setError(messageFor(err));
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
          <button type="button" className="portal-button is-outline" onClick={onCancel}>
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
  const [busy, setBusy] = useState(false);
  const id = useId();

  const reset = () => {
    setFile(null);
    setPreview(null);
    setUploaded(null);
    setError("");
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
      onSaved(result);
    } catch (err) {
      if (err.code === "version_conflict") {
        // Saved somewhere else meanwhile: take the newest version and keep the picked photo.
        const fresh = await api.get("me").catch(() => null);
        if (fresh?.person) onRefresh(fresh);
        setError("Your profile changed somewhere else. Save again to use this photo.");
      } else {
        setError(err.fields?.photo ?? messageFor(err));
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
      {file && person.showOnSite && person.siteApproved && (
        <p className="portal-site-what">
          Saving a new photo takes your card off entcornell.com until an admin approves it.
        </p>
      )}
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
      {error && (
        <p id={`${id}-error`} className="portal-error" role="alert">
          {error}
        </p>
      )}
    </section>
  );
}

// A member signed in with Google: their own profile, from GET /me.
function MemberProfile() {
  const { data, reload } = usePortal();
  const [me, setMe] = useState(null);
  const [loadError, setLoadError] = useState(null);
  const [editing, setEditing] = useState(false);
  const [notice, setNotice] = useState("");

  useEffect(() => {
    let live = true;
    api.get("me").then(
      (result) => live && setMe(result),
      (error) => live && setLoadError(error),
    );
    return () => {
      live = false;
    };
  }, []);

  if (loadError) {
    return (
      <p className="portal-error" role="alert">
        {messageFor(loadError)}
      </p>
    );
  }
  if (!me) return <p className="portal-intro">Loading your profile...</p>;

  const refresh = (result) =>
    setMe((current) => ({ account: result.account ?? current.account, person: result.person }));
  // Each change also refreshes the directory, so it shows the new profile too.
  const saved = (result, message) => {
    refresh(result);
    setEditing(false);
    setNotice(message);
    reload();
  };
  const confirm = async () => {
    try {
      saved(await api.post("me/review"), "Thanks. Your profile is confirmed.");
    } catch (error) {
      setNotice(messageFor(error));
    }
  };

  const { account, person } = me;
  // Moving to another Google account changes the account, not the profile.
  const switched = (result) => setMe((current) => ({ ...current, account: result.account }));
  const signIn = account && <SignInAccount account={account} onSwitched={switched} />;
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
          onSaved={(result) => saved(result, "Your profile is in the directory.")}
          onCancel={() => {}}
        />
        {signIn}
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
            <button
              type="button"
              className="portal-button is-outline"
              onClick={() => setEditing(true)}
            >
              Fix something
            </button>
          </div>
        </div>
      )}
      {editing ? (
        <ProfileForm
          person={person}
          onSaved={(result) => saved(result, "Saved.")}
          onCancel={() => setEditing(false)}
        />
      ) : (
        <div className="portal-profile">
          <div className="portal-person-head">
            <Avatar person={shown} />
            <h2>{shown.name}</h2>
          </div>
          <PhotoField
            person={person}
            onSaved={(result) => saved(result, "Your photo is saved.")}
            onRefresh={refresh}
          />
          <SiteProfile
            person={person}
            onSaved={(result) => saved(result, "Your choices for entcornell.com are saved.")}
            onRefresh={refresh}
          />
          <PersonDetails person={shown} />
          <button
            type="button"
            className="portal-button is-outline portal-edit-profile"
            onClick={() => {
              setNotice("");
              setEditing(true);
            }}
          >
            Edit profile
          </button>
          <ContactEmail
            person={person}
            onSaved={(result) => saved(result, "Your contact email is saved.")}
            onRefresh={refresh}
          />
          {signIn}
        </div>
      )}
    </>
  );
}

// The brother or admin password: no profile, but Google sign-in is one click away.
// An invite link opened while reading with the password goes along with the Google sign-in.
function SharedPassword({ admin }) {
  const { session } = usePortal();
  const [error, setError] = useState("");
  const clientId = session.features?.google && session.features.googleClientId;
  const { token, invite } = useInvite();
  const fail = useCallback((err) => setError(messageFor(err)), []);
  const onCredential = useGoogleSignIn(token, fail);

  return (
    <>
      <p className="portal-intro">
        {admin
          ? "You're signed in with the admin password, which has no profile. Sign in with Google to have one."
          : "You're reading with the brother password. Sign in with Google to edit your profile and add ventures."}
      </p>
      <InviteNote invite={invite} />
      {clientId && (
        <div className="portal-account-google">
          <GoogleSignIn clientId={clientId} onCredential={onCredential} />
        </div>
      )}
      {error && (
        <p className="portal-error" role="alert">
          {error}
        </p>
      )}
      <p>
        Not in the directory?{" "}
        <a href={mailTo("Add me to the directory", "Name:\nClass:\nYear:\nMajor:\nLocation:\n")}>
          Ask us to add you
        </a>
        .
      </p>
    </>
  );
}

export default function Account() {
  const { session, signOut } = usePortal();
  return (
    <>
      <PageTitle>Account</PageTitle>
      {session.kind === "account" ? (
        <MemberProfile />
      ) : (
        <SharedPassword admin={session.kind === "admin"} />
      )}
      <button
        type="button"
        className="portal-button is-outline portal-account-signout"
        onClick={signOut}
      >
        Sign out
      </button>
    </>
  );
}
