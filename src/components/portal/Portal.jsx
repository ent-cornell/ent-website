import { Suspense, useCallback, useEffect, useState } from "react";
import { NavLink, Outlet, useLocation, useSearchParams } from "react-router-dom";
import { api, waitMessage } from "./api";
import GoogleSignIn from "./GoogleSignIn";
import { PortalProvider, usePortal } from "./PortalContext";
import "./Portal.css";

const PAGES = [
  ["/portal", "Directory"],
  ["/portal/ventures", "Ventures"],
  ["/portal/professionals", "Professionals"],
  ["/portal/lineage", "Lineage"],
  ["/portal/match", "Match"],
  ["/portal/resources", "Resources"],
  ["/portal/connections", "Connections"],
  ["/portal/history", "History"],
  ["/portal/account", "Account"],
];

const INVITE_PROBLEMS = {
  expired: "This invite link has expired.",
  revoked: "This invite link was turned off.",
  used_up: "This invite link has been used up.",
  unknown: "This invite link doesn't work.",
};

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

// Invite links (/portal?invite=…) carry their token into the Google sign-in.
function useInvite() {
  const [params] = useSearchParams();
  const token = params.get("invite");
  const [invite, setInvite] = useState(null);
  useEffect(() => {
    if (!token) return undefined;
    let live = true;
    api.get(`auth/invite?token=${encodeURIComponent(token)}`).then(
      (result) => live && setInvite(result),
      (error) => live && setInvite({ valid: false, error }),
    );
    return () => {
      live = false;
    };
  }, [token]);
  return { token: invite?.valid ? token : null, invite: token ? invite : null };
}

function InviteNote({ invite }) {
  if (!invite) return null;
  if (invite.valid) {
    return (
      <p className="portal-invite">
        You're invited{invite.label ? `: ${invite.label}` : ""}. Sign in with Google to join.
      </p>
    );
  }
  const problem = invite.error
    ? messageFor(invite.error)
    : (INVITE_PROBLEMS[invite.reason] ?? INVITE_PROBLEMS.unknown);
  return (
    <p className="portal-invite">{problem} You can still sign in and an admin will let you in.</p>
  );
}

// Sends Google's ID token to the API, with the invite when there is one.
function useGoogleSignIn(token, onError) {
  const { startSession } = usePortal();
  const [, setParams] = useSearchParams();
  return useCallback(
    async (credential) => {
      try {
        const session = await api.post(
          "auth/google",
          token ? { credential, invite: token } : { credential },
        );
        if (token) setParams({}, { replace: true });
        await startSession(session);
      } catch (error) {
        onError(error);
      }
    },
    [token, startSession, setParams, onError],
  );
}

function SignIn() {
  const { session, loadError, startSession } = usePortal();
  const { token, invite } = useInvite();
  const [password, setPassword] = useState("");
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
            <GoogleSignIn clientId={google} onCredential={onCredential} />
            <p className="portal-or">or, to read only, the brother password</p>
          </>
        )}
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
        <button type="submit" className="portal-button" disabled={waiting}>
          Sign in
        </button>
      </form>
    </main>
  );
}

// A Google account nobody has let in yet: it can say who it is, then wait.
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
      <form onSubmit={submit}>
        <img src="/emblem.svg" alt="" width="56" height="56" />
        <h1>Almost in</h1>
        <p>
          {account.email ? `You're signed in as ${account.email}. ` : ""}An admin has to approve
          your account before you can see the portal.
          {PENDING_NOTES[session.decision] ? ` ${PENDING_NOTES[session.decision]}` : ""}
        </p>
        <InviteNote invite={invite} />
        {token && session.features?.googleClientId && (
          <GoogleSignIn clientId={session.features.googleClientId} onCredential={onCredential} />
        )}
        <label className="portal-field">
          Tell the admins who you are
          <textarea
            rows={4}
            maxLength={500}
            placeholder="Your name, pledge class and year"
            value={note}
            onChange={(e) => {
              setNote(e.target.value);
              setStatus("");
            }}
          />
        </label>
        <p className="portal-error" aria-live="polite">
          {status}
        </p>
        <button type="submit" className="portal-button" disabled={waiting}>
          Send
        </button>
        <button type="button" className="portal-link portal-signout" onClick={signOut}>
          Sign out
        </button>
      </form>
    </main>
  );
}

function Frame() {
  const { data, loadError, reload, isAdmin } = usePortal();
  const { pathname } = useLocation();
  const pages = isAdmin ? [...PAGES, ["/portal/admin", "Admin"]] : PAGES;

  let page;
  if (pathname.startsWith("/portal/admin") && !isAdmin) {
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
      <nav className="portal-nav" aria-label="Portal">
        {pages.map(([to, label]) => (
          <NavLink key={to} to={to} end={to === "/portal"}>
            {label}
          </NavLink>
        ))}
      </nav>
      <main className="portal-main">{page}</main>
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
