import { useCallback, useState } from "react";
import GoogleSignIn from "./GoogleSignIn";
import { useGoogleSignIn, useInvite } from "./invite";
import InviteNote from "./InviteNote";
import { usePortal } from "./PortalContext";
import { errorText } from "./useLoad";

const mailTo = (subject, body) =>
  `mailto:ent.cornell@gmail.com?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;

/**
 * What Profile and Account show to the brother or admin password: no profile, but Google sign-in
 * is one click away. An invite link opened while reading with the password goes along with it.
 */
export default function SharedPassword() {
  const { session } = usePortal();
  const [error, setError] = useState("");
  const clientId = session.features?.google && session.features.googleClientId;
  const { token, invite } = useInvite();
  const fail = useCallback((err) => setError(errorText(err)), []);
  const onCredential = useGoogleSignIn(token, fail);

  return (
    <>
      <p className="portal-intro">
        {session.kind === "admin"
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
