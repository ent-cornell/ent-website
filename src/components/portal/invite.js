// Invite links (/portal/join#invite=…, or ?invite=… from older links) carry a token that lets
// the first Google account presenting it in. The token is a credential, so it leaves the
// address before the portal makes any call (no Referer, log or history entry keeps it) and
// waits in this tab's sessionStorage until a Google sign-in uses it or it turns out invalid.
import { useCallback, useEffect, useState } from "react";
import { api } from "./api";
import { usePortal } from "./PortalContext";

const KEY = "ent-portal-invite";

function stored() {
  try {
    return window.sessionStorage.getItem(KEY);
  } catch {
    return null;
  }
}

/** Forgets the invite: after it was used, or when the API says it doesn't work. */
export function forgetInvite() {
  try {
    window.sessionStorage.removeItem(KEY);
  } catch {
    // Storage is off: there is nothing to forget.
  }
}

/** Moves an invite token from the address to this tab's storage. Returns the token kept. */
export function takeInviteFromAddress() {
  const url = new URL(window.location.href);
  const hash = new URLSearchParams(url.hash.slice(1));
  const token = hash.get("invite") || url.searchParams.get("invite");
  if (!token) return stored();
  try {
    window.sessionStorage.setItem(KEY, token);
  } catch {
    // Storage is off: the invite only lasts until the page reloads.
  }
  url.searchParams.delete("invite");
  hash.delete("invite");
  const rest = hash.toString();
  window.history.replaceState(
    window.history.state,
    "",
    `${url.pathname}${url.search}${rest ? `#${rest}` : ""}`,
  );
  return token;
}

/** The kept invite, checked with the API: { token (when valid), invite (what the API said) }. */
export function useInvite() {
  const [token] = useState(stored);
  const [invite, setInvite] = useState(null);
  useEffect(() => {
    if (!token) return undefined;
    let live = true;
    api.post("auth/invite", { token }).then(
      (result) => {
        if (!result?.valid) forgetInvite();
        if (live) setInvite(result);
      },
      (error) => live && setInvite({ valid: false, error }),
    );
    return () => {
      live = false;
    };
  }, [token]);
  return { token: invite?.valid ? token : null, invite: token ? invite : null };
}

/** Sends Google's ID token to the API, with the invite when there is one. */
export function useGoogleSignIn(token, onError) {
  const { startSession } = usePortal();
  return useCallback(
    async (credential) => {
      try {
        const session = await api.post(
          "auth/google",
          token ? { credential, invite: token } : { credential },
        );
        if (token) forgetInvite();
        await startSession(session);
      } catch (error) {
        onError(error);
      }
    },
    [token, startSession, onError],
  );
}
