// Signing in and out: the brother and admin passwords, Google, invite links and invite codes,
// and moving an account to another Google account.
import { verifyGoogleIdToken } from "../auth/google.js";
import { inviteCodeHash, normalizeInviteCode } from "../auth/inviteCode.js";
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
  codeAccountKey,
  codeIpKey,
  googleSwitchKey,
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
  conflict,
  forbidden,
  googleNotConfigured,
  invalid,
  pendingApproval,
  signInRequired,
  unauthenticated,
} from "../http/errors.js";
import { INVITE_TOKEN, sha256Hex } from "../ids.js";
import { inviteProblem, serializeAccount, sessionView } from "../serialize.js";
import { validateBody } from "../validate.js";

const LOGIN_FIELDS = { password: { type: "secret", required: true, max: 1024 } };

const GOOGLE_FIELDS = {
  credential: { type: "secret", required: true, max: 8192 },
  invite: { type: "secret", max: 200 },
};

const INVITE_FIELDS = { token: { type: "secret", required: true, max: 200 } };

const CODE_FIELDS = { code: { type: "secret", required: true, max: 40 } };

// The one answer to every code that doesn't let the account in, so a guess learns nothing.
const WRONG_CODE = "That code doesn't work. Check it with whoever sent it.";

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

// Google's ID token, checked against Google's keys, issuer, audience (GOOGLE_CLIENT_ID), expiry
// and verified email: the same checks for signing in and for moving an account. Throws
// GoogleTokenError with a reason when one fails.
function verifyCredential(ctx, credential) {
  return verifyGoogleIdToken(credential, {
    audience: ctx.config.googleClientId,
    jwks: ctx.google.jwks,
    issuer: ctx.google.issuer,
    currentDate: ctx.now(),
  });
}

function rejectionMessage(reason) {
  return reason === "email_unverified"
    ? "Google hasn't verified that email address."
    : "Google sign-in didn't work. Try again.";
}

async function verifiedIdentity(ctx, credential) {
  try {
    return await verifyCredential(ctx, credential);
  } catch (error) {
    const reason = error?.reason ?? "invalid";
    if (await logGoogleRejection(ctx.store)) {
      await ctx.audit("auth.google", { details: { decision: "rejected", reason } });
    }
    throw unauthenticated(rejectionMessage(reason));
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
    inviteRefused = null,
  } = await decideSignIn(ctx.store, identity, {
    inviteToken: invite,
  });
  // The account went away while the sign-in ran (nothing in the API deletes one).
  if (!account) throw unauthenticated(rejectionMessage("gone"));
  const details = {
    decision,
    verifiedVia: account.verifiedVia ?? null,
    personId: account.personId ?? null,
    inviteId,
    ...(inviteRefused ? { inviteRefused } : {}),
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

// Only a pending Google account types a code: the passwords sign in with Google first, and an
// active account is already in. A disabled account counts as signed out before this runs.
function pendingAccount(principal) {
  if (principal.kind === "password") throw signInRequired();
  if (principal.kind !== "account") throw forbidden("Sign in with Google to use a code.");
  if (principal.status !== "pending") throw conflict("Your account is already approved.");
  return principal.account;
}

// Why a code didn't work, for the audit log only: the answer is the same every time.
async function codeProblem(ctx, codeHash, refused) {
  if (!codeHash) return "malformed";
  if (refused) return refused;
  const invite = await ctx.store.invites.findByCodeHash(codeHash);
  return inviteProblem(invite, ctx.now()) ?? "used_up";
}

// The store's redemption of a code, with a person someone else linked at the same moment read
// as the store's own refusal of an invite whose person is taken.
async function redeemWith(ctx, codeHash, accountId) {
  if (!codeHash) return { status: "pending", invite: null, refused: null };
  try {
    return await ctx.store.invites.redeemCode(codeHash, accountId);
  } catch (error) {
    if (error?.code === "conflict")
      return { status: "pending", invite: null, refused: "person_taken" };
    throw error;
  }
}

// POST /auth/code { code }: a pending Google account types the code of a member invite and is
// let in at once, exactly as if it had opened the invite's link and signed in: a use is taken,
// the account is linked to the invite's person, and the new session carries the invite so a
// new profile starts in its pledge class. Every code that doesn't work (unknown, expired,
// revoked, used up, not a code at all, or naming a person another account holds) gets the same
// 400. Tries count against the account (5 per 15 minutes), and those the account limit lets
// through and that don't work against the address (20 an hour), so one account can't use up
// its network's budget. The use, the activation and the link happen together only while the
// account is still pending (store.invites.redeemCode): several tries sent at once take one use,
// a link signing in at the same moment too, and an account an admin disables meanwhile stays
// disabled. The audit log records each try without the code.
export async function redeemCode(ctx) {
  const account = pendingAccount(ctx.principal);
  const { code } = validateBody(CODE_FIELDS, ctx.body);
  await takeAttempt(ctx.store, codeAccountKey(account.id), RATE_LIMITS.codePerAccount);
  const ipAttempt = await takeAttempt(ctx.store, codeIpKey(ctx.ipHash), RATE_LIMITS.codePerIp);
  const normalized = normalizeInviteCode(code);
  const codeHash = normalized ? inviteCodeHash(ctx.config.sessionSecret, normalized) : null;
  const redeemed = await redeemWith(ctx, codeHash, account.id);
  if (redeemed.status !== "pending") {
    // Another try from this account got it in first, an admin disabled it meanwhile (the 403 a
    // disabled account gets at sign-in), or it is gone (signed out).
    await ctx.store.rateLimit.refund(codeIpKey(ctx.ipHash), ipAttempt.window);
    if (redeemed.status === "active") throw conflict("Your account is already approved.");
    if (redeemed.status === null) throw unauthenticated();
    throw accountDisabled();
  }
  const { invite } = redeemed;
  if (!invite) {
    const reason = await codeProblem(ctx, codeHash, redeemed.refused);
    await ctx.audit("auth.code", { details: { result: "failed", reason } });
    throw invalid(WRONG_CODE, { code: "doesn't work" });
  }
  await ctx.store.rateLimit.refund(codeIpKey(ctx.ipHash), ipAttempt.window);
  const active = await ctx.store.accounts.get(account.id);
  const { account: current, person } = await withLinkedPerson(ctx.store, active);
  const { payload, cookie } = await sessionFor(ctx, {
    kind: "account",
    accountId: current.id,
    inviteId: invite.id,
  });
  const principal = accountPrincipal(current, person, payload);
  await ctx.audit("auth.code", {
    principal,
    details: { result: "redeemed", inviteId: invite.id, personId: current.personId ?? null },
  });
  return {
    body: { ...(await sessionBody(ctx, principal)), decision: "invite" },
    cookies: [cookie],
  };
}

const SWITCH_FIELDS = { credential: { type: "secret", required: true, max: 8192 } };

// Only an active member's own Google session moves its account: never the brother or admin
// password, which have no account, and never an account still waiting for approval.
function activeAccount(principal) {
  if (principal.kind === "password") throw signInRequired();
  if (principal.kind !== "account") {
    throw forbidden("Sign in with Google to change the Google account you sign in with.");
  }
  if (principal.status !== "active") throw pendingApproval();
  return principal.account;
}

// The answer to each refusal of store.accounts.switchGoogle. The token itself never goes
// anywhere but the check.
const SWITCH_REFUSALS = {
  same_account: () =>
    invalid("That's the Google account you sign in with now. Pick another one.", {
      credential: "same account",
    }),
  taken: () =>
    conflict(
      "That Google account already has its own portal account. Ask an admin to move your profile to it.",
      { credential: "has its own account" },
    ),
  not_active: () => accountDisabled(),
  gone: () => unauthenticated(),
};

function switchRefusal(error) {
  if (error?.code === "not_found") return "gone";
  if (error?.details?.reason === "same_account") return "same_account";
  if (error?.details?.reason === "not_active") return "not_active";
  if (error?.code === "conflict" && error.details?.field === "googleSub") return "taken";
  return null;
}

// POST /me/google { credential }: an active member moves their portal account to another
// Google account, for example a personal Gmail before they lose a school one. The new ID token
// is verified exactly as at sign-in, and the account's Google subject, email, name and picture
// become the new account's in one store call (store.accounts.switchGoogle), so the old Google
// account no longer signs in to it. The account keeps its id, profile, role and this session.
// A Google account another portal account has (pending ones included) is refused: an admin
// moves the profile instead (POST /admin/accounts/:id/move). Every try counts against the
// account (5 an hour) and is audited as account.google with its result (and, once switched,
// the old and new email), never the token.
export async function switchGoogle(ctx) {
  if (!ctx.config.googleClientId) throw googleNotConfigured();
  const account = activeAccount(ctx.principal);
  const { credential } = validateBody(SWITCH_FIELDS, ctx.body);
  await takeAttempt(ctx.store, googleSwitchKey(account.id), RATE_LIMITS.googleSwitchPerAccount);
  const audit = (details) =>
    ctx.audit("account.google", { collection: "accounts", recordId: account.id, details });
  let identity;
  try {
    identity = await verifyCredential(ctx, credential);
  } catch (error) {
    const reason = error?.reason ?? "invalid";
    await audit({ result: "rejected", reason });
    throw invalid(rejectionMessage(reason), { credential: "didn't work" });
  }
  let updated;
  try {
    updated = await ctx.store.accounts.switchGoogle(account.id, {
      googleSub: identity.sub,
      email: identity.email,
      name: identity.name,
      pictureUrl: identity.picture,
    });
  } catch (error) {
    const reason = switchRefusal(error);
    if (!reason) throw error;
    await audit({ result: "refused", reason });
    throw SWITCH_REFUSALS[reason]();
  }
  // Where the account went, by email, so an admin can follow it in the log; never the Google ID.
  await audit({
    result: "switched",
    changed: ["googleSub", "email"],
    from: account.email,
    to: updated.email,
  });
  const { account: current, person } = await withLinkedPerson(ctx.store, updated);
  const principal = accountPrincipal(current, person, ctx.principal.session);
  return { body: { account: serializeAccount(current, principal) } };
}
