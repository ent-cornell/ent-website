import { Suspense, useCallback, useEffect, useRef, useState } from "react";
import { NavLink, Outlet, useLocation } from "react-router-dom";
import { api, waitMessage } from "./api";
import GoogleSignIn from "./GoogleSignIn";
import { forgetInvite, takeInviteFromAddress, useGoogleSignIn, useInvite } from "./invite";
import InviteNote from "./InviteNote";
import PasswordInput from "./PasswordInput";
import { PortalProvider, usePortal } from "./PortalContext";
import { toLookAtCount } from "./siteApproval";
import "./Portal.css";

// Admin shows to admins only, and Account is always the last tab.
const ADMIN = "/portal/admin";
const PAGES = [
  ["/portal", "Directory"],
  ["/portal/profile", "Profile"],
  ["/portal/ventures", "Ventures"],
  ["/portal/professionals", "Professionals"],
  ["/portal/lineage", "Lineage"],
  ["/portal/match", "Match"],
  ["/portal/resources", "Resources"],
  ["/portal/connections", "Connections"],
  ["/portal/history", "History"],
  [ADMIN, "Admin"],
  ["/portal/account", "Account"],
];
// The pages with a Google button and an invite note of their own (SharedPassword.jsx).
const OWN_SIGN_IN = ["/portal/profile", "/portal/account"];

const PENDING_NOTES = {
  roster_taken: "Your email matches a profile that another account already uses.",
  roster_unconfirmed:
    "You're on the roster, but Google doesn't host this email, so an admin has to confirm it.",
};

function messageFor(error) {
  if (error.code === "rate_limited") return waitMessage(error);
  if (error.code === "bad_password") {
    return "That's not the password. Ask a brother for the current one.";
  }
  return error.message;
}

// Blocks a form while the API asks to wait after too many tries.
function useWait() {
  const [until, setUntil] = useState(0);
  useEffect(() => {
    if (!until) return undefined;
    const timer = setTimeout(() => setUntil(0), Math.max(0, until - Date.now()));
    return () => clearTimeout(timer);
  }, [until]);
  const block = useCallback((error) => {
    if (error.code === "rate_limited") setUntil(Date.now() + (error.retryAfter ?? 60) * 1000);
  }, []);
  return [Boolean(until), block];
}

function SignIn() {
  const { session, loadError, startSession } = usePortal();
  const { token, invite } = useInvite();
  const [password, setPassword] = useState("");
  const [shown, setShown] = useState(false);
  const [error, setError] = useState("");
  const [waiting, block] = useWait();
  const fail = useCallback(
    (err) => {
      block(err);
      setError(messageFor(err));
    },
    [block],
  );
  const onCredential = useGoogleSignIn(token, fail);
  const google = session?.features?.google && session.features.googleClientId;

  const submit = async (e) => {
    e.preventDefault();
    try {
      await startSession(await api.post("auth/login", { password }));
      setShown(false);
    } catch (err) {
      fail(err);
    }
  };

  const notice = session?.ended ? "Your session ended. Sign in again." : loadError?.message;
  return (
    <main className="portal-signin">
      <form onSubmit={submit}>
        <img src="/emblem.svg" alt="" width="56" height="56" />
        <h1>Member Portal</h1>
        <p>For ENT brothers and alumni.</p>
        {notice && <p className="portal-notice">{notice}</p>}
        <InviteNote invite={invite} />
        {google && (
          <>
            <GoogleSignIn
              clientId={google}
              onCredential={onCredential}
              failedText="Google sign-in didn't load. Check your connection, or use the brother password."
            />
            <p className="portal-or">or, to read only, the brother password</p>
          </>
        )}
        <PasswordInput
          label="Password"
          shown={shown}
          onShownChange={setShown}
          autoComplete="current-password"
          required
          value={password}
          aria-invalid={Boolean(error)}
          aria-describedby="portal-error"
          onChange={(e) => {
            setPassword(e.target.value);
            // While the form waits, the message says why its button is off: typing keeps it.
            if (!waiting) setError("");
          }}
        />
        <p id="portal-error" className="portal-error" role="alert">
          {error}
        </p>
        <button type="submit" className="portal-button" disabled={waiting}>
          Sign in
        </button>
      </form>
    </main>
  );
}

// A code from the chapter: the short form of an invite, typed after signing in with Google.
// Once it works the session is active and the portal opens, as after an invite link.
function CodeForm() {
  const { startSession } = usePortal();
  const [code, setCode] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [waiting, block] = useWait();

  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    try {
      await startSession(await api.post("auth/code", { code }));
    } catch (err) {
      block(err);
      setError(messageFor(err));
      setBusy(false);
    }
  };

  return (
    <form className="portal-code" onSubmit={submit}>
      <label className="portal-field">
        Have a code from the chapter? Type it to get in now
        <input
          required
          maxLength={40}
          autoComplete="off"
          autoCapitalize="characters"
          spellCheck={false}
          placeholder="XXXX-XXXX"
          value={code}
          aria-invalid={Boolean(error)}
          aria-describedby="portal-code-error"
          onChange={(e) => {
            setCode(e.target.value);
            if (!waiting) setError("");
          }}
        />
      </label>
      <p id="portal-code-error" className="portal-error" role="alert">
        {error}
      </p>
      <button type="submit" className="portal-button" disabled={busy || waiting}>
        Get in
      </button>
    </form>
  );
}

// A Google account nobody has let in yet: it can type a code from the chapter and get in now,
// or say who it is and wait for an admin.
function Waiting() {
  const { session, signOut } = usePortal();
  const account = session.account ?? {};
  const { token, invite } = useInvite();
  const [note, setNote] = useState(account.requestNote ?? "");
  const [status, setStatus] = useState("");
  const [waiting, block] = useWait();
  const fail = useCallback(
    (err) => {
      block(err);
      setStatus(messageFor(err));
    },
    [block],
  );
  const onCredential = useGoogleSignIn(token, fail);

  const submit = async (e) => {
    e.preventDefault();
    try {
      await api.patch("me/request", { note });
      setStatus("Sent. An admin will see it.");
    } catch (err) {
      fail(err);
    }
  };

  return (
    <main className="portal-signin">
      <div className="portal-signin-card">
        <img src="/emblem.svg" alt="" width="56" height="56" />
        <h1>Almost in</h1>
        {account.email && <p>You're signed in as {account.email}.</p>}
        <InviteNote invite={invite} />
        {token && session.features?.googleClientId && (
          <GoogleSignIn clientId={session.features.googleClientId} onCredential={onCredential} />
        )}
        <CodeForm />
        <p className="portal-or">or wait for an admin</p>
        <form onSubmit={submit}>
          <p>
            No code? An admin can approve your account instead.
            {PENDING_NOTES[session.decision] ? ` ${PENDING_NOTES[session.decision]}` : ""}
          </p>
          <label className="portal-field">
            Tell the admins who you are
            <textarea
              rows={4}
              maxLength={500}
              placeholder="Your name, pledge class and year"
              value={note}
              onChange={(e) => {
                setNote(e.target.value);
                if (!waiting) setStatus("");
              }}
            />
          </label>
          <p className="portal-error" aria-live="polite">
            {status}
          </p>
          <button type="submit" className="portal-button is-outline" disabled={waiting}>
            Send
          </button>
        </form>
        <button type="button" className="portal-link portal-signout" onClick={signOut}>
          Sign out
        </button>
      </div>
    </main>
  );
}

// A brother reading with a password who opened an invite link: the invite and a Google button,
// above every page but Profile and Account, which have their own.
function ReaderInvite() {
  const { session } = usePortal();
  const { token, invite } = useInvite();
  const [error, setError] = useState("");
  const onCredential = useGoogleSignIn(token, (err) => setError(messageFor(err)));
  const clientId = session.features?.google && session.features.googleClientId;
  if (!invite) return null;
  return (
    <div className="portal-box portal-reader-invite">
      <InviteNote invite={invite} />
      {token && clientId && <GoogleSignIn clientId={clientId} onCredential={onCredential} />}
      {error && (
        <p className="portal-error" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}

function Frame() {
  const { session, data, loadError, reload, isAdmin } = usePortal();
  const { pathname } = useLocation();
  const pages = isAdmin ? PAGES : PAGES.filter(([to]) => to !== ADMIN);
  // An admin sees how many ventures and brothers' cards on entcornell.com are new there or
  // changed since an admin checked them.
  const toLook = isAdmin && data ? toLookAtCount(data) : 0;
  const member = session.kind === "account";

  // A member who is already in has no use for an invite.
  useEffect(() => {
    if (member) forgetInvite();
  }, [member]);

  // On a phone the nav scrolls sideways: keep the current page's tab in view, and again when it
  // widens after the scroll, as when the Admin tab's count or the site's fonts load.
  const navRef = useRef(null);
  useEffect(() => {
    const active = navRef.current?.querySelector(`a[href="${pathname}"]`);
    if (!active) return undefined;
    const show = () => active.scrollIntoView?.({ inline: "center", block: "nearest" });
    show();
    if (typeof ResizeObserver !== "function") return undefined;
    const observer = new ResizeObserver(show);
    observer.observe(active);
    return () => observer.disconnect();
  }, [pathname]);

  let page;
  if (pathname.startsWith(ADMIN) && !isAdmin) {
    page = <p className="portal-empty">Only admins can open this page.</p>;
  } else if (data) {
    page = (
      <Suspense fallback={<output>Loading...</output>}>
        <Outlet />
      </Suspense>
    );
  } else if (loadError) {
    page = (
      <div className="portal-empty">
        <p>{loadError.code === "rate_limited" ? waitMessage(loadError) : loadError.message}</p>
        <button type="button" className="portal-button" onClick={reload}>
          Try again
        </button>
      </div>
    );
  } else {
    page = <output>Loading...</output>;
  }

  return (
    <div className="portal-frame">
      <nav className="portal-nav" aria-label="Portal" ref={navRef}>
        {pages.map(([to, label]) => {
          const count = to === ADMIN ? toLook : 0;
          return (
            <NavLink
              key={to}
              to={to}
              end={to === "/portal"}
              aria-label={count > 0 ? `${label}, ${count} to look at` : undefined}
            >
              {label}
              {count > 0 && <span className="portal-nav-count">{count}</span>}
            </NavLink>
          );
        })}
      </nav>
      <main className="portal-main">
        {!member && !OWN_SIGN_IN.some((to) => pathname.startsWith(to)) && <ReaderInvite />}
        {page}
      </main>
    </div>
  );
}

function Gate() {
  const { session, loadError, canRead } = usePortal();
  if (!session)
    return loadError ? <SignIn /> : <output className="portal-signin">Loading...</output>;
  if (canRead) return <Frame />;
  if (session.kind === "account" && session.status === "pending") return <Waiting />;
  return <SignIn />;
}

// The gate and the frame of the portal. Its pages, and the member data they show, are
// separate files that are only downloaded after signing in (see App.jsx); the data itself
// comes from the portal API once the session can read it.
export default function Portal() {
  // Before the first API call, so no request's Referer carries an invite's token.
  useState(takeInviteFromAddress);
  return (
    <div className="portal">
      {/* React moves this to <head>: search engines should not list the portal. */}
      <meta name="robots" content="noindex" />
      <PortalProvider>
        <Gate />
      </PortalProvider>
    </div>
  );
}
