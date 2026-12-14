import { waitMessage } from "./api";

const INVITE_PROBLEMS = {
  expired: "This invite link has expired.",
  revoked: "This invite link was turned off.",
  used_up: "This invite link has been used up.",
  unknown: "This invite link doesn't work.",
};

/** What an invite link is for, or why it doesn't work, as useInvite reports it. */
export default function InviteNote({ invite }) {
  if (!invite) return null;
  if (invite.valid) {
    return (
      <p className="portal-invite">
        You're invited{invite.label ? `: ${invite.label}` : ""}. Sign in with Google to join.
      </p>
    );
  }
  const { error } = invite;
  const problem = error
    ? error.code === "rate_limited"
      ? waitMessage(error)
      : error.message
    : (INVITE_PROBLEMS[invite.reason] ?? INVITE_PROBLEMS.unknown);
  return (
    <p className="portal-invite">{problem} You can still sign in and an admin will let you in.</p>
  );
}
