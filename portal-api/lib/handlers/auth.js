// Signing in and out: the brother and admin passwords, Google, and invite links.
import { verifyGoogleIdToken } from "../auth/google.js";
import { knownBrowserCookie, knownPasswordKind } from "../auth/knownBrowser.js";
import { verifyPassword } from "../auth/password.js";
import {
  SIGNED_OUT,
  accountPrincipal,
  adminPrincipal,
  passwordPrincipal,
  withLinkedPerson,
} from "../auth/principal.js";
import {
  RATE_LIMITS,
  beginGoogleSignIn,
  beginLogin,
  inviteCheckKey,
  logGoogleRejection,
  refundGoogleSignIn,
  refundLogin,
  takeAttempt,
  takeGlobalLogin,
} from "../auth/rateLimit.js";
import {
  activePasswordHash,
  clearSessionCookie,
  issueSession,
  passwordStamp,
  sessionEpoch,
} from "../auth/session.js";
import { decideSignIn } from "../auth/signIn.js";
import {
  accountDisabled,
  badPassword,
  googleNotConfigured,
  unauthenticated,
} from "../http/errors.js";
import { INVITE_TOKEN, sha256Hex } from "../ids.js";
import { inviteProblem, sessionView } from "../serialize.js";
import { validateBody } from "../validate.js";

const LOGIN_FIELDS = { password: { type: "secret", required: true, max: 1024 } };

const GOOGLE_FIELDS = {
  credential: { type: "secret", required: true, max: 8192 },
  invite: { type: "secret", max: 200 },
};

const INVITE_FIELDS = { token: { type: "secret", required: true, max: 200 } };

async function sessionFor(ctx, { kind, accountId, inviteId, pw }) {
  const settings = await ctx.settings();
  return issueSession({
    kind,
    accountId,
    inviteId,
    pw,
    epoch: sessionEpoch(settings),
    now: ctx.now(),
    secret: ctx.config.sessionSecret,
    secure: ctx.secureCookies,
  });
}

// The session as a response reports it. A member's own profile goes through the same filter
// as every record (a hidden big, for one, isn't shown).
async function sessionBody(ctx, principal) {
  const view = principal.person ? await ctx.view(principal) : null;
  return sessionView(principal, ctx.config, view);
}

// GET /auth/session. Never a 401: a signed-out visitor just gets authenticated: false.
export async function getSession(ctx) {
  return { body: await sessionBody(ctx, ctx.principal) };
}

// { kind, hash, globalAttempt }: the password's kind and hash, kind null when it matches
// neither. The brother password is checked first, then the admin one; one changed from the
// admin page (stored in settings) wins over the environment. Each check of a password the
// browser hasn't proven it knows takes the global budget first, and `globalAttempt` is that
// attempt when it was taken (null otherwise). An admin browser counts as knowing both: it can
// set the brother password. `attempt` is this login's per-address attempt from beginLogin.
async function passwordKind(ctx, password, settings, attempt) {
  const known = knownPasswordKind(ctx.request, {
    secret: ctx.config.sessionSecret,
    settings,
    config: ctx.config,
    now: ctx.now(),
  });
  let globalAttempt = null;
  for (const kind of ["password", "admin"]) {
    if (!globalAttempt && known !== kind && known !== "admin") {
      globalAttempt = await takeGlobalLogin(ctx.store, ctx.ipHash, attempt);
    }
    const hash = activePasswordHash(kind, settings, ctx.config);
    if (hash && (await verifyPassword(password, hash))) return { kind, hash, globalAttempt };
  }
  return { kind: null, globalAttempt };
}

// POST /auth/login { password }
export async function login(ctx) {
  const { password } = validateBody(LOGIN_FIELDS, ctx.body);
  const attempt = await beginLogin(ctx.store, ctx.ipHash);
  const settings = await ctx.settings();
  const { kind, hash, globalAttempt } = await passwordKind(ctx, password, settings, attempt);
  if (!kind) {
    await ctx.audit("auth.login", { details: { result: "bad_password" } });
    throw badPassword();
  }
  await refundLogin(ctx.store, ctx.ipHash, attempt, globalAttempt);
  const pw = passwordStamp(ctx.config.sessionSecret, hash);
  const { payload, cookie } = await sessionFor(ctx, { kind, pw });
  const known = knownBrowserCookie({
    kind,
    pw,
    now: ctx.now(),
    secret: ctx.config.sessionSecret,
    secure: ctx.secureCookies,
  });
  const principal =
    kind === "admin"
      ? adminPrincipal(payload, ctx.request.headers.get("x-portal-actor"))
      : passwordPrincipal(payload);
  await ctx.audit("auth.login", { principal, details: { result: kind } });
  return { body: sessionView(principal, ctx.config), cookies: [cookie, known] };
}

// POST /auth/logout
export async function logout(ctx) {
  return {
    body: sessionView(SIGNED_OUT, ctx.config),
    cookies: [clearSessionCookie({ secure: ctx.secureCookies })],
  };
}

async function verifiedIdentity(ctx, credential) {
  try {
    return await verifyGoogleIdToken(credential, {
      audience: ctx.config.googleClientId,
      jwks: ctx.google.jwks,
      issuer: ctx.google.issuer,
      currentDate: ctx.now(),
    });
  } catch (error) {
    const reason = error?.reason ?? "invalid";
    if (await logGoogleRejection(ctx.store)) {
      await ctx.audit("auth.google", { details: { decision: "rejected", reason } });
    }
    const message =
      reason === "email_unverified"
        ? "Google hasn't verified that email address."
        : "Google sign-in didn't work. Try again.";
    throw unauthenticated(message);
  }
}

// POST /auth/google { credential, invite? }: see lib/auth/signIn.js for who gets in. Every
// decision is audited (never the token), except that only the first rejected token of each
// window is: the rest are counted. Pending accounts get a session too, which only reaches
// /auth/session, /me and the approval request.
export async function googleSignIn(ctx) {
  if (!ctx.config.googleClientId) throw googleNotConfigured();
  const { credential, invite } = validateBody(GOOGLE_FIELDS, ctx.body);
  const attempt = await beginGoogleSignIn(ctx.store, ctx.ipHash);
  const identity = await verifiedIdentity(ctx, credential);
  const {
    account,
    decision,
    inviteId = null,
  } = await decideSignIn(ctx.store, identity, {
    inviteToken: invite,
  });
  const details = {
    decision,
    verifiedVia: account.verifiedVia ?? null,
    personId: account.personId ?? null,
    inviteId,
  };
  if (account.status === "disabled") {
    const principal = accountPrincipal(account, null, null);
    await ctx.audit("auth.google", { principal, details });
    throw accountDisabled();
  }
  if (account.status === "active") await refundGoogleSignIn(ctx.store, ctx.ipHash, attempt);
  const touched = await ctx.store.accounts.touchLogin(account.id);
  const { account: current, person } = await withLinkedPerson(ctx.store, touched);
  const { payload, cookie } = await sessionFor(ctx, {
    kind: "account",
    accountId: current.id,
    inviteId,
  });
  const principal = accountPrincipal(current, person, payload);
  await ctx.audit("auth.google", { principal, details });
  return { body: { ...(await sessionBody(ctx, principal)), decision }, cookies: [cookie] };
}

// POST /auth/invite { token } tells the join page what an invite is for, without using it up.
// The token travels in the body, never in a URL, so request logs and Referer headers never
// carry it.
export async function checkInvite(ctx) {
  await takeAttempt(ctx.store, inviteCheckKey(ctx.ipHash), RATE_LIMITS.inviteCheckPerIp);
  const { token } = validateBody(INVITE_FIELDS, ctx.body);
  const invite = INVITE_TOKEN.test(token)
    ? await ctx.store.invites.findByTokenHash(sha256Hex(token))
    : null;
  const problem = inviteProblem(invite, ctx.now());
  if (problem) {
    return {
      body: { valid: false, reason: problem, label: null, pledgeClass: null, expiresAt: null },
    };
  }
  return {
    body: {
      valid: true,
      reason: null,
      label: invite.label,
      pledgeClass: invite.pledgeClass ?? null,
      expiresAt: invite.expiresAt,
    },
  };
}
