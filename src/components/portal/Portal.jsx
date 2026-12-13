import { Suspense, useState } from "react";
import { NavLink, Outlet } from "react-router-dom";
import { isSignedIn, signIn, signOut } from "./portalAccess";
import "./Portal.css";

function SignIn({ onSignIn }) {
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");

  const submit = async (e) => {
    e.preventDefault();
    try {
      if (await signIn(password)) onSignIn();
      else setError("That's not the password. Ask a brother for the current one.");
    } catch {
      setError("This browser can't check the password. Open the site over https.");
    }
  };

  return (
    <main className="portal-signin">
      <form onSubmit={submit}>
        <img src="/emblem.svg" alt="" width="56" height="56" />
        <h1>Member Portal</h1>
        <p>For ENT brothers and alumni.</p>
        <label className="portal-field">
          Password
          <input
            type="password"
            autoComplete="current-password"
            required
            value={password}
            aria-invalid={Boolean(error)}
            aria-describedby="portal-error"
            onChange={(e) => {
              setPassword(e.target.value);
              setError("");
            }}
          />
        </label>
        <p id="portal-error" className="portal-error" role="alert">
          {error}
        </p>
        <button type="submit" className="portal-button">
          Sign in
        </button>
      </form>
    </main>
  );
}

// The gate and the frame of the portal. Its pages, and the alumni data they carry, are
// separate files that are only downloaded after signing in (see App.jsx).
export default function Portal() {
  const [signedIn, setSignedIn] = useState(isSignedIn);
  const onSignOut = () => {
    signOut();
    setSignedIn(false);
  };

  return (
    <div className="portal">
      {/* React moves this to <head>: search engines should not list the portal. */}
      <meta name="robots" content="noindex" />
      {signedIn ? (
        <div className="portal-frame">
          <nav className="portal-nav" aria-label="Portal">
            <NavLink to="/portal" end>
              Directory
            </NavLink>
            <NavLink to="/portal/connections">Connections</NavLink>
            <NavLink to="/portal/history">History</NavLink>
            <NavLink to="/portal/account">Account</NavLink>
          </nav>
          <main className="portal-main">
            <Suspense fallback={<output>Loading...</output>}>
              <Outlet context={{ onSignOut }} />
            </Suspense>
          </main>
        </div>
      ) : (
        <SignIn onSignIn={() => setSignedIn(true)} />
      )}
    </div>
  );
}
