import { useCallback, useEffect, useId, useRef, useState } from "react";
import { api, waitMessage } from "./api";
import GoogleSignIn from "./GoogleSignIn";
import { usePortal } from "./PortalContext";
import { fieldMessage } from "./fieldMessages";

const messageFor = (error) => (error.code === "rate_limited" ? waitMessage(error) : error.message);

// What a field's problem from the API reads as here.
const EMAIL_PROBLEMS = { "already used": "Another profile already uses that email." };

/**
 * The email on the member's own profile: where the chapter reaches them. Saved with the
 * profile's version, like every other change to it.
 */
export function ContactEmail({ person, onSaved, onRefresh }) {
  const [editing, setEditing] = useState(false);
  const [value, setValue] = useState(person.email ?? "");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const id = useId();

  const start = () => {
    setValue(person.email ?? "");
    setError("");
    setEditing(true);
  };

  const save = async (e) => {
    e.preventDefault();
    const email = value.trim();
    if (email === (person.email ?? "")) {
      setEditing(false);
      return;
    }
    setBusy(true);
    setError("");
    try {
      const result = await api.patch("me/profile", { email }, { version: person.version });
      setEditing(false);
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
              onClick={() => setEditing(false)}
            >
              Cancel
            </button>
          </div>
        </form>
      ) : (
        <>
          <p className="portal-account-value">{person.email || "No email yet."}</p>
          <button type="button" className="portal-button is-outline" onClick={start}>
            {person.email ? "Change email" : "Add an email"}
          </button>
        </>
      )}
      {error && (
        <p id={`${id}-error`} className="portal-error" role="alert">
          {error}
        </p>
      )}
    </section>
  );
}

/**
 * The Google account the member signs in with, and a way to move the portal account to another
 * one (POST /me/google) before they lose this one.
 */
export function SignInAccount({ account, onSwitched }) {
  const { session } = usePortal();
  const clientId = session.features?.google && session.features.googleClientId;
  const [linking, setLinking] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const id = useId();
  // Focus follows the section's content as it swaps: to the instructions when moving starts,
  // back to the button that started it on Cancel or once the move is done.
  const moveButton = useRef(null);
  const instructions = useRef(null);
  const swapped = useRef(false);

  useEffect(() => {
    if (!swapped.current) return;
    swapped.current = false;
    (linking ? instructions : moveButton).current?.focus();
  }, [linking]);

  const startLinking = (value) => {
    swapped.current = true;
    setLinking(value);
  };

  const onCredential = useCallback(
    async (credential) => {
      setError("");
      try {
        const result = await api.post("me/google", { credential });
        swapped.current = true;
        setLinking(false);
        setNotice(
          `You now sign in with ${result.account.email}. Your old Google account no longer signs you in.`,
        );
        onSwitched(result);
      } catch (err) {
        setError(messageFor(err));
      }
    },
    [onSwitched],
  );

  return (
    <section className="portal-account-section" aria-labelledby={`${id}-heading`}>
      <h3 id={`${id}-heading`}>Sign-in</h3>
      <p>
        You sign in with the Google account{" "}
        <strong className="portal-account-value">{account.email}</strong>.
      </p>
      {notice && <output className="portal-box">{notice}</output>}
      {clientId && !linking && (
        <>
          <p>
            Leaving Cornell, or losing access to this account? Move your portal account to another
            Google account first, such as a personal Gmail. Your profile and everything else stay
            the same.
          </p>
          <button
            ref={moveButton}
            type="button"
            className="portal-button is-outline"
            onClick={() => {
              setNotice("");
              setError("");
              startLinking(true);
            }}
          >
            Use another Google account
          </button>
        </>
      )}
      {clientId && linking && (
        <div className="portal-account-link">
          <p ref={instructions} tabIndex={-1}>
            Sign in to the Google account you want to use from now on. Once it works,{" "}
            {account.email} no longer signs you in.
          </p>
          <p>
            If Google&apos;s button shows {account.email}, open the arrow on it and choose
            &ldquo;Use another account&rdquo; to pick a different one.
          </p>
          <div className="portal-account-google">
            <GoogleSignIn
              clientId={clientId}
              onCredential={onCredential}
              text="continue_with"
              failedText="Google sign-in didn't load. Check your connection and try again."
            />
          </div>
          <button type="button" className="portal-link" onClick={() => startLinking(false)}>
            Cancel
          </button>
        </div>
      )}
      {error && (
        <p className="portal-error" role="alert">
          {error}
        </p>
      )}
    </section>
  );
}
