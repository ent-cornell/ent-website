// Who is making a request. Every request resolves to a principal:
//   none      no valid session
//   password  the shared brother password: reads everything except members-only fields
//   account   a Google sign-in; role member or admin, status pending or active
//   admin     the break-glass admin password: full admin
// `actor` is the name stored as createdBy / updatedBy and in the audit log, and
// `actorPersonId` the member's linked person stored next to it (null for the two passwords).
import { LIMITS } from "../schema.js";
import { parseCookies } from "../http/cookies.js";
import {
  SESSION_COOKIE,
  activePasswordHash,
  passwordStamp,
  sessionEpoch,
  verifySession,
} from "./session.js";

export const SIGNED_OUT = Object.freeze({
  kind: "none",
  role: null,
  status: null,
  account: null,
  person: null,
  actor: null,
  actorPersonId: null,
  session: null,
});

export function passwordPrincipal(session) {
  return {
    kind: "password",
    role: "reader",
    status: "active",
    account: null,
    person: null,
    actor: null,
    actorPersonId: null,
    session,
  };
}

function decodeActor(header) {
  try {
    return decodeURIComponent(header);
  } catch {
    return header;
  }
}

// "Admin", or "Admin (Name)" when the client sends X-Portal-Actor (percent-encoded).
export function adminActor(header) {
  const name = header
    ? decodeActor(header)
        .replace(/\p{Cc}/gu, "")
        .trim()
        .slice(0, LIMITS.maxActorLength)
        .trim()
    : "";
  return name ? `Admin (${name})` : "Admin";
}

export function adminPrincipal(session, actorHeader) {
  return {
    kind: "admin",
    role: "admin",
    status: "active",
    account: null,
    person: null,
    actor: adminActor(actorHeader),
    actorPersonId: null,
    session,
  };
}

// The name a member's changes carry, stored with their person: serializeRecord shows it only
// to those who can see that person, so a hidden member's name reaches admins and themself
// alone, and shows again if they are shown again. "Admin" names the admin password, so a
// member whose name starts with it is marked as a member.
function memberActor(account, person) {
  const name = person?.name || account.name || "Member";
  return /^admin/i.test(name) ? `${name} (member)` : name;
}

export function accountPrincipal(account, person, session) {
  return {
    kind: "account",
    role: account.role,
    status: account.status,
    account,
    person: person ?? null,
    actor: memberActor(account, person),
    actorPersonId: person?.id ?? null,
    session,
  };
}

// The account and the person it links to. A link to a deleted person counts as no link, so the
// member can make a new profile instead of being stuck without one; restoring the person brings
// the link back.
export async function withLinkedPerson(store, account) {
  if (!account.personId) return { account, person: null };
  const person = await store.get("people", account.personId);
  return person ? { account, person } : { account: { ...account, personId: null }, person: null };
}

// Reads the session cookie. Account sessions reload the account each time, because an admin
// can change its role or status at any moment; a disabled account counts as signed out.
// `clear` is true when a cookie was sent but is no longer good, so the response removes it.
export async function resolvePrincipal(ctx) {
  const token = parseCookies(ctx.request.headers.get("cookie")).get(SESSION_COOKIE);
  if (!token) return { principal: SIGNED_OUT, clear: false };
  const settings = await ctx.settings();
  const check = verifySession(token, ctx.config.sessionSecret, {
    now: ctx.now(),
    epoch: sessionEpoch(settings),
  });
  if (!check.valid) return { principal: SIGNED_OUT, clear: true };
  const { payload } = check;
  if (payload.kind !== "account") {
    // A password session is good only while the password it signed in with is the active one.
    const hash = activePasswordHash(payload.kind, settings, ctx.config);
    if (!hash || payload.pw !== passwordStamp(ctx.config.sessionSecret, hash)) {
      return { principal: SIGNED_OUT, clear: true };
    }
  }
  if (payload.kind === "password") return { principal: passwordPrincipal(payload), clear: false };
  if (payload.kind === "admin") {
    const actorHeader = ctx.request.headers.get("x-portal-actor");
    return { principal: adminPrincipal(payload, actorHeader), clear: false };
  }
  const stored = await ctx.store.accounts.get(payload.accountId);
  if (!stored || stored.status === "disabled") return { principal: SIGNED_OUT, clear: true };
  const { account, person } = await withLinkedPerson(ctx.store, stored);
  return { principal: accountPrincipal(account, person, payload), clear: false };
}
