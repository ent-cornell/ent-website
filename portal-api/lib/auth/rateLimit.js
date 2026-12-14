// Rate limits over store.rateLimit, which counts hits in a fixed window per key. Addresses are
// the keyed hashes from clientIp.js, which groups an IPv6 /64 as one address.
import { rateLimited } from "../http/errors.js";

const FIFTEEN_MINUTES = 15 * 60;
const ONE_HOUR = 60 * 60;
const ONE_DAY = 24 * 60 * 60;

export const RATE_LIMITS = {
  // Failed password logins, per address and across all of them (browsers that have proven the
  // password they try skip the global one).
  loginPerIp: { windowSeconds: FIFTEEN_MINUTES, max: 10 },
  loginGlobal: { windowSeconds: FIFTEEN_MINUTES, max: 300 },
  // Every password login, right or wrong: each one costs a scrypt and an audit entry.
  loginAttemptsPerIp: { windowSeconds: FIFTEEN_MINUTES, max: 30 },
  // Google sign-ins that don't end in an active session (bad tokens, pending accounts).
  googlePerIp: { windowSeconds: FIFTEEN_MINUTES, max: 30 },
  // Rejected Google tokens: only the first of each window is written to the audit log.
  googleRejectionsLogged: { windowSeconds: FIFTEEN_MINUTES, max: 1 },
  inviteCheckPerIp: { windowSeconds: FIFTEEN_MINUTES, max: 30 },
  // Invite codes typed by pending accounts: every try counts against the account, and the
  // tries that don't work against the address, so a chapter typing one code on one network
  // isn't blocked but nobody can guess through many accounts from one place.
  codePerAccount: { windowSeconds: FIFTEEN_MINUTES, max: 5 },
  codePerIp: { windowSeconds: ONE_HOUR, max: 20 },
  requestNotesPerAccount: { windowSeconds: ONE_DAY, max: 5 },
  // A member moving their account to another Google account: every try, right or wrong.
  googleSwitchPerAccount: { windowSeconds: ONE_HOUR, max: 5 },
  // A member's changes to their own email or NetID, which a hidden member's can refuse (see
  // limitUniqueChanges in handlers/records.js).
  uniqueValuesPerAccount: { windowSeconds: ONE_DAY, max: 5 },
  photoUploadsPerUploader: { windowSeconds: ONE_DAY, max: 20 },
};

const loginKey = (ipHash) => `login:ip:${ipHash}`;
const loginAttemptsKey = (ipHash) => `login:any:${ipHash}`;
const LOGIN_GLOBAL_KEY = "login:global";
const googleKey = (ipHash) => `google:ip:${ipHash}`;
export const inviteCheckKey = (ipHash) => `invite:ip:${ipHash}`;
export const codeAccountKey = (accountId) => `code:account:${accountId}`;
export const codeIpKey = (ipHash) => `code:ip:${ipHash}`;
export const googleSwitchKey = (accountId) => `google-switch:account:${accountId}`;

// Counts one attempt and throws 429 (with Retry-After) once the window's limit is passed. The
// result's `window` is what refunding this attempt takes.
export async function takeAttempt(store, key, limit) {
  const result = await store.rateLimit.hit(key, limit);
  if (!result.allowed) throw rateLimited(result.retryAfterSeconds);
  return result;
}

// A password login counts against its address before any password is checked, so a blocked
// address is refused whether or not its guess is right, and many guesses sent at once can't all
// slip past the counter. The attempts limit is never refunded: it caps what one address can
// make the server do, right passwords included. Returns the attempt, { window } of the failure
// count, which takeGlobalLogin and refundLogin take.
export async function beginLogin(store, ipHash) {
  await takeAttempt(store, loginAttemptsKey(ipHash), RATE_LIMITS.loginAttemptsPerIp);
  const { window } = await takeAttempt(store, loginKey(ipHash), RATE_LIMITS.loginPerIp);
  return { window };
}

// The global budget, taken before checking a password the browser hasn't proven it knows (see
// knownBrowser.js). The per-address limits come first, so a blocked address stops using it up;
// when it refuses, the address gets its failure attempt back. Returns the global attempt.
export async function takeGlobalLogin(store, ipHash, attempt) {
  try {
    const { window } = await takeAttempt(store, LOGIN_GLOBAL_KEY, RATE_LIMITS.loginGlobal);
    return { window };
  } catch (error) {
    await store.rateLimit.refund(loginKey(ipHash), attempt.window);
    throw error;
  }
}

// A successful login gives back exactly the failure attempts it took (the global one only when
// it took it), each to the window it was counted in, so only failures count: brothers signing
// in one after another from a shared network never pile up, a correct brother password never
// wipes earlier guesses at the admin one, and a refund landing after a window rolled over never
// erases the new window's failures.
export async function refundLogin(store, ipHash, attempt, globalAttempt = null) {
  await store.rateLimit.refund(loginKey(ipHash), attempt.window);
  if (globalAttempt) await store.rateLimit.refund(LOGIN_GLOBAL_KEY, globalAttempt.window);
}

// A Google sign-in counts before the token is checked. There is no global cap: a flood from
// many addresses must not lock every member out, and Google sign-in is how members get in
// while the password logins are capped. Returns the attempt for refundGoogleSignIn.
export async function beginGoogleSignIn(store, ipHash) {
  const { window } = await takeAttempt(store, googleKey(ipHash), RATE_LIMITS.googlePerIp);
  return { window };
}

// A sign-in that ends in an active session gives its attempt back (to the window it was counted
// in), so a chapter signing in on one network isn't blocked; bad tokens and new pending
// accounts stay counted.
export async function refundGoogleSignIn(store, ipHash, attempt) {
  await store.rateLimit.refund(googleKey(ipHash), attempt.window);
}

// True for the first rejected Google token of the window: later ones are only counted, so a
// flood of bad tokens can't fill the audit log.
export async function logGoogleRejection(store) {
  const { allowed } = await store.rateLimit.hit(
    "google:rejected",
    RATE_LIMITS.googleRejectionsLogged,
  );
  return allowed;
}
