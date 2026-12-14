// Signing in and out: the brother and admin passwords, Google, and invite links.
import { verifyGoogleIdToken } from "../auth/google.js";
import { verifyPassword } from "../auth/password.js";
import {
  SIGNED_OUT,
  accountPrincipal,
  adminPrincipal,
  passwordPrincipal,
} from "../auth/principal.js";
import {
  RATE_LIMITS,
  beginLogin,
  forgiveLogin,
  inviteCheckKey,
  takeAttempt,
} from "../auth/rateLimit.js";
import { clearSessionCookie, issueSession, sessionEpoch } from "../auth/session.js";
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

async function sessionFor(ctx, { kind, accountId, inviteId }) {
  const settings = await ctx.settings();
  return issueSession({
    kind,
    accountId,
    inviteId,
    epoch: sessionEpoch(settings),
    now: ctx.now(),
    secret: ctx.config.sessionSecret,
    secure: ctx.secureCookies,
  });
}

// GET /auth/session. Never a 401: a signed-out visitor just gets authenticated: false.
export async function getSession(ctx) {
  return { body: sessionView(ctx.principal, ctx.config) };
}

// The password's kind: the brother password first, then the admin one. A password changed from
// the admin page (stored in settings) wins over the environment.
async function passwordKind(ctx, password) {
  const settings = await ctx.settings();
  const brother = settings.passwordHash || ctx.config.passwordHash;
  const admin = settings.adminPasswordHash || ctx.config.adminPasswordHash;
  if (brother && (await verifyPassword(password, brother))) return "password";
  if (admin && (await verifyPassword(password, admin))) return "admin";
  return null;
}

// POST /auth/login { password }
export async function login(ctx) {
  const { password } = validateBody(LOGIN_FIELDS, ctx.body);
  const attempt = await beginLogin(ctx.store, ctx.ipHash);
  const kind = await passwordKind(ctx, password);
  if (!kind) {
    await ctx.audit("auth.login", { details: { result: "bad_password" } });
    throw badPassword();
  }
  await forgiveLogin(ctx.store, ctx.ipHash, attempt);
  const { payload, cookie } = await sessionFor(ctx, { kind });
  const principal =
    kind === "admin"
      ? adminPrincipal(payload, ctx.request.headers.get("x-portal-actor"))
      : passwordPrincipal(payload);
  await ctx.audit("auth.login", { principal, details: { result: kind } });
  return { body: sessionView(principal, ctx.config), cookies: [cookie] };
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
    await ctx.audit("auth.google", { details: { decision: "rejected", reason } });
    const message =
      reason === "email_unverified"
        ? "Google hasn't verified that email address."
        : "Google sign-in didn't work. Try again.";
    throw unauthenticated(message);
  }
}

// POST /auth/google { credential, invite? }: see lib/auth/signIn.js for who gets in. Every
// decision is audited (never the token). Pending accounts get a session too, which only reaches
// /auth/session, /me and the approval request.
export async function googleSignIn(ctx) {
  if (!ctx.config.googleClientId) throw googleNotConfigured();
  const { credential, invite } = validateBody(GOOGLE_FIELDS, ctx.body);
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
  await ctx.store.accounts.touchLogin(account.id);
  const current = (await ctx.store.accounts.get(account.id)) ?? account;
  const person = current.personId ? await ctx.store.get("people", current.personId) : null;
  const { payload, cookie } = await sessionFor(ctx, {
    kind: "account",
    accountId: current.id,
    inviteId,
  });
  const principal = accountPrincipal(current, person, payload);
  await ctx.audit("auth.google", { principal, details });
  return { body: { ...sessionView(principal, ctx.config), decision }, cookies: [cookie] };
}

// GET /auth/invite?token=… tells the join page what an invite is for, without using it up.
export async function checkInvite(ctx) {
  await takeAttempt(ctx.store, inviteCheckKey(ctx.ipHash), RATE_LIMITS.inviteCheckPerIp);
  const token = ctx.query.get("token") ?? "";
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
