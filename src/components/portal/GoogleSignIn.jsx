import { useEffect, useRef, useState } from "react";

const SCRIPT = "https://accounts.google.com/gsi/client";
let loading = null;

// Google's sign-in script, added to the page once and only when a button needs it.
function loadGoogle() {
  if (window.google?.accounts?.id) return Promise.resolve(window.google);
  loading ??= new Promise((resolve, reject) => {
    const script = document.createElement("script");
    script.src = SCRIPT;
    script.async = true;
    script.onload = () => resolve(window.google);
    script.onerror = () => {
      loading = null;
      script.remove();
      reject(new Error("Google's sign-in didn't load"));
    };
    document.head.append(script);
  });
  return loading;
}

/**
 * Google's "Sign in with Google" button. onCredential gets the ID token to send to the API;
 * `text` is the button's wording in Google's terms ("signin_with", "continue_with").
 * `failedText` is what shows when Google's script doesn't load.
 */
export default function GoogleSignIn({
  clientId,
  onCredential,
  text = "signin_with",
  failedText = "Google sign-in didn't load. Check your connection, or use the brother password.",
}) {
  const ref = useRef(null);
  const latest = useRef(onCredential);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    latest.current = onCredential;
  }, [onCredential]);

  useEffect(() => {
    let live = true;
    loadGoogle().then(
      (google) => {
        if (!live || !ref.current) return;
        google.accounts.id.initialize({
          client_id: clientId,
          callback: (response) => latest.current(response.credential),
          ux_mode: "popup",
          cancel_on_tap_outside: true,
        });
        google.accounts.id.renderButton(ref.current, {
          type: "standard",
          theme: "outline",
          size: "large",
          shape: "pill",
          text,
          // Google draws the button at a fixed width, from 200 to 400 pixels.
          width: Math.max(200, Math.min(ref.current.offsetWidth || 280, 400)),
        });
      },
      () => live && setFailed(true),
    );
    return () => {
      live = false;
    };
  }, [clientId, text]);

  if (failed) {
    return <p className="portal-hint">{failedText}</p>;
  }
  return <div ref={ref} className="portal-google" />;
}
