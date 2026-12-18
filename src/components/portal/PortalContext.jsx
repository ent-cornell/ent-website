import {
  Suspense,
  createContext,
  lazy,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from "react";
import { SESSION_ENDED, api, photoUrl } from "./api";

// Lazy, like the pages: the dialog's file carries the directory's own data.
const PersonDialog = lazy(() => import("./PersonDialog"));

const PortalContext = createContext(null);

const isAccount = (session) => session?.kind === "account" && session.status === "active";
const canRead = (session) =>
  session?.kind === "password" || session?.kind === "admin" || isAccount(session);

// What GET /auth/session says for a visitor who isn't signed in, keeping what it knew of the
// sign-in options. `ended` tells the sign-in page to say why the visitor is back.
const signedOut = (session, ended = false) => ({
  authenticated: false,
  kind: null,
  role: null,
  status: null,
  account: null,
  person: null,
  expiresAt: null,
  features: session?.features ?? { google: false, googleClientId: null },
  ended,
});

// The person dialog was drawn for the directory's own data: this gives an API person the same
// shape, with the ventures they founded and the people they share the most tags with.
function forDialog(person, data) {
  return {
    id: person.id,
    name: person.name,
    email: person.email ?? null,
    image: photoUrl(person.photo) ?? "/emblem.svg",
    isAlum: person.status === "alumni",
    extra: [person.currentTitle, person.currentCompany].filter(Boolean).join(", ") || null,
    pledgeClass: person.pledgeClass,
    year: person.gradYear ? String(person.gradYear) : null,
    major: person.majors,
    location: person.location,
    involvement: person.involvement,
    hobbies: person.hobbies,
    ventures: data.ventures.filter((v) => v.founderIds?.includes(person.id)).map((v) => v.name),
    eboards: (person.positions ?? []).map((p) => (p.term ? `${p.title} (${p.term})` : p.title)),
    tags: [...(person.interests ?? []), ...(person.industries ?? [])],
  };
}

function inCommon(person, data, limit = 4) {
  return data.people
    .filter((p) => p.id !== person.id)
    .map((p) => forDialog(p, data))
    .map((p) => ({ person: p, shared: p.tags.filter((tag) => person.tags.includes(tag)) }))
    .filter(({ shared }) => shared.length > 1)
    .sort((a, b) => b.shared.length - a.shared.length)
    .slice(0, limit);
}

/** The session and the portal's data, loaded once for every page. */
export function PortalProvider({ children }) {
  const [session, setSession] = useState(null);
  const [data, setData] = useState(null);
  const [loadError, setLoadError] = useState(null);
  const [openId, setOpenId] = useState(null);

  const end = useCallback(() => {
    setSession((current) => signedOut(current, Boolean(current?.authenticated || current?.ended)));
    setData(null);
    setOpenId(null);
  }, []);

  // Data only loads for a session that may read it: pending accounts get nothing.
  const loadData = useCallback(
    async (next) => {
      setLoadError(null);
      if (!canRead(next)) {
        setData(null);
        return;
      }
      try {
        setData(await api.get("bootstrap"));
      } catch (error) {
        if (error.status === 401) end();
        else setLoadError(error);
      }
    },
    [end],
  );

  const startSession = useCallback(
    (next) => {
      setSession(next);
      return loadData(next);
    },
    [loadData],
  );

  const reload = useCallback(async () => {
    try {
      const next = await api.get("auth/session");
      setLoadError(null);
      await startSession(next);
    } catch (error) {
      setLoadError(error);
    }
  }, [startSession]);

  const signOut = useCallback(async () => {
    try {
      setSession(await api.post("auth/logout"));
    } catch {
      // The cookie may outlive a failed call, but this browser still leaves the portal.
      setSession((current) => signedOut(current));
    }
    setData(null);
    setOpenId(null);
    // The sign-in screen is much shorter than most portal pages: it opens at its top.
    window.scrollTo(0, 0);
  }, []);

  useEffect(() => {
    let live = true;
    api.get("auth/session").then(
      (next) => live && startSession(next),
      (error) => live && setLoadError(error),
    );
    return () => {
      live = false;
    };
  }, [startSession]);

  useEffect(() => {
    window.addEventListener(SESSION_ENDED, end);
    return () => window.removeEventListener(SESSION_ENDED, end);
  }, [end]);

  const value = useMemo(() => {
    const peopleById = new Map((data?.people ?? []).map((p) => [p.id, p]));
    const personId = session?.kind === "account" ? session.account?.personId : null;
    return {
      session,
      data,
      reload,
      signOut,
      canWrite: session?.kind === "admin" || isAccount(session),
      isAdmin: session?.role === "admin" && (session.kind === "admin" || isAccount(session)),
      me: personId ? (peopleById.get(personId) ?? session.person ?? null) : null,
      peopleById,
      openPerson: setOpenId,
      // For the gate: whether the session can read, the last load error and a new session.
      canRead: canRead(session),
      loadError,
      startSession,
    };
  }, [session, data, reload, signOut, loadError, startSession]);

  const open = openId && data ? value.peopleById.get(openId) : null;
  const person = open ? forDialog(open, data) : null;
  const close = useCallback(() => setOpenId(null), []);

  return (
    <PortalContext.Provider value={value}>
      {children}
      {person && (
        <Suspense fallback={null}>
          <PersonDialog
            person={person}
            matches={inCommon(person, data)}
            onOpen={(p) => setOpenId(p.id)}
            onClose={close}
          />
        </Suspense>
      )}
    </PortalContext.Provider>
  );
}

/** { session, data, reload, signOut, canWrite, isAdmin, me, peopleById, openPerson } */
// oxlint-disable-next-line react/only-export-components -- the provider's own hook belongs here
export function usePortal() {
  const value = useContext(PortalContext);
  if (!value) throw new Error("usePortal needs a PortalProvider around it");
  return value;
}
