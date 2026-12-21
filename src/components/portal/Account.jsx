import { useCallback, useId, useState } from "react";
import { Link } from "react-router-dom";
import { api } from "./api";
import GoogleSignIn from "./GoogleSignIn";
import PageTitle from "./PageTitle";
import { usePortal } from "./PortalContext";
import SharedPassword from "./SharedPassword";
import { errorText } from "./useLoad";
import { useSwapFocus } from "./useSwapFocus";

/**
 * The Google account the member signs in with, and a way to move the portal account to another
 * one (POST /me/google) before they lose this one.
 */
function SignInAccount({ account, onSwitched }) {
  const { session } = usePortal();
  const clientId = session.features?.google && session.features.googleClientId;
  const [linking, setLinking] = useState(false);
  // The account it just moved to: the session says so too once it has loaded again.
  const [moved, setMoved] = useState(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const id = useId();
  const { opened, closed } = useSwapFocus(linking);
  const { email } = moved ?? account;

  const onCredential = useCallback(
    async (credential) => {
      setError("");
      try {
        const result = await api.post("me/google", { credential });
        setLinking(false);
        setMoved(result.account);
        setNotice(
          `You now sign in with ${result.account.email}. Your old Google account no longer signs you in.`,
        );
        onSwitched();
      } catch (err) {
        setError(errorText(err));
      }
    },
    [onSwitched],
  );

  return (
    <section className="portal-account-section" aria-labelledby={`${id}-heading`}>
      <h2 id={`${id}-heading`}>Sign-in</h2>
      <p>
        You sign in with the Google account{" "}
        <strong className="portal-account-value">{email}</strong>.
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
            ref={closed}
            type="button"
            className="portal-button is-outline"
            onClick={() => {
              setNotice("");
              setLinking(true);
            }}
          >
            Use another Google account
          </button>
        </>
      )}
      {clientId && linking && (
        <div className="portal-account-link">
          <p ref={opened} tabIndex={-1}>
            Sign in to the Google account you want to use from now on. Once it works, {email} no
            longer signs you in.
          </p>
          <p>
            If Google&apos;s button shows {email}, open the arrow on it and choose &ldquo;Use
            another account&rdquo; to pick a different one.
          </p>
          <div className="portal-account-google">
            <GoogleSignIn clientId={clientId} onCredential={onCredential} text="continue_with" />
          </div>
          <button
            type="button"
            className="portal-link"
            onClick={() => {
              setError("");
              setLinking(false);
            }}
          >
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

/** How you sign in, and Sign out. What you say about yourself is on Profile. */
export default function Account() {
  const { session, reload, signOut } = usePortal();
  return (
    <>
      <PageTitle>Account</PageTitle>
      {session.kind === "account" ? (
        <>
          <p className="portal-intro">
            This is how you sign in. To change your photo, your details, your contact email or your
            card on entcornell.com, go to <Link to="/portal/profile">Profile</Link>.
          </p>
          {/* Moving to another Google account changes the session's: it loads again. */}
          <SignInAccount account={session.account} onSwitched={reload} />
        </>
      ) : (
        <SharedPassword />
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
