import { useId, useState } from "react";
import { api, waitMessage } from "./api";
import { fieldMessage } from "./fieldMessages";
import { useSwapFocus } from "./useSwapFocus";

const messageFor = (error) => (error.code === "rate_limited" ? waitMessage(error) : error.message);

// What a field's problem from the API reads as here.
const EMAIL_PROBLEMS = { "already used": "Another profile already uses that email." };

/**
 * The email on the member's own profile: where the chapter reaches them. Saved with the
 * profile's version, like every other change to it.
 */
export default function ContactEmail({ person, onSaved, onRefresh }) {
  const [editing, setEditing] = useState(false);
  const [value, setValue] = useState(person.email ?? "");
  const [error, setError] = useState("");
  const [saved, setSaved] = useState(false);
  const [busy, setBusy] = useState(false);
  const id = useId();
  const { opened, closed } = useSwapFocus(editing);

  const start = () => {
    setValue(person.email ?? "");
    setSaved(false);
    setEditing(true);
  };
  const cancel = () => {
    setError("");
    setEditing(false);
  };

  const save = async (e) => {
    e.preventDefault();
    const email = value.trim();
    if (email === (person.email ?? "")) {
      cancel();
      return;
    }
    setBusy(true);
    setError("");
    try {
      const result = await api.patch("me/profile", { email }, { version: person.version });
      setEditing(false);
      setSaved(true);
      onSaved(result);
    } catch (err) {
      if (err.code === "version_conflict") {
        const fresh = await api.get("me").catch(() => null);
        if (fresh?.person) onRefresh(fresh);
        setError("Your profile changed somewhere else. Save again to use this email.");
      } else {
        const problem = err.fields?.email;
        setError(problem ? (EMAIL_PROBLEMS[problem] ?? fieldMessage(problem)) : messageFor(err));
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="portal-account-section" aria-labelledby={`${id}-heading`}>
      <h3 id={`${id}-heading`}>Contact email</h3>
      <p>
        This is where the chapter reaches you, and the email members see on your profile. If it is a
        school address, change it to one you will keep before you lose it, for example when you
        graduate.
      </p>
      {editing ? (
        <form className="portal-account-email" onSubmit={save} noValidate>
          <label htmlFor={`${id}-email`}>Email</label>
          <input
            ref={opened}
            id={`${id}-email`}
            type="email"
            autoComplete="email"
            maxLength={254}
            value={value}
            aria-describedby={error ? `${id}-error` : undefined}
            aria-invalid={error ? true : undefined}
            onChange={(e) => setValue(e.target.value)}
          />
          <div className="portal-actions">
            <button type="submit" className="portal-button" disabled={busy}>
              {busy ? "Saving..." : "Save email"}
            </button>
            <button
              type="button"
              className="portal-button is-outline"
              disabled={busy}
              onClick={cancel}
            >
              Cancel
            </button>
          </div>
        </form>
      ) : (
        <>
          <p className="portal-account-value">{person.email || "No email yet."}</p>
          <button ref={closed} type="button" className="portal-button is-outline" onClick={start}>
            {person.email ? "Change email" : "Add an email"}
          </button>
        </>
      )}
      {saved && <output className="portal-box">Your contact email is saved.</output>}
      {error && (
        <p id={`${id}-error`} className="portal-error" role="alert">
          {error}
        </p>
      )}
    </section>
  );
}
