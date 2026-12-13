// Rate limits over store.rateLimit.hit, which counts one hit per call in a fixed window.
import { rateLimited } from "../http/errors.js";

const FIFTEEN_MINUTES = 15 * 60;

export const RATE_LIMITS = {
  loginPerIp: { windowSeconds: FIFTEEN_MINUTES, max: 10 },
  loginGlobal: { windowSeconds: FIFTEEN_MINUTES, max: 300 },
  inviteCheckPerIp: { windowSeconds: FIFTEEN_MINUTES, max: 30 },
};

const loginKey = (ipHash) => `login:ip:${ipHash}`;
const LOGIN_GLOBAL_KEY = "login:global";
export const inviteCheckKey = (ipHash) => `invite:ip:${ipHash}`;

// Counts one attempt and throws 429 (with Retry-After) once the window's limit is passed.
export async function takeAttempt(store, key, limit) {
  const result = await store.rateLimit.hit(key, limit);
  if (!result.allowed) throw rateLimited(result.retryAfterSeconds);
  return result;
}

// Password logins count before the password is checked, so a blocked address can't keep
// guessing; the store can't read a counter without adding to it. The per-address limit comes
// first, so a blocked address stops using up the global budget.
export async function beginLogin(store, ipHash) {
  const perIp = await takeAttempt(store, loginKey(ipHash), RATE_LIMITS.loginPerIp);
  await takeAttempt(store, LOGIN_GLOBAL_KEY, RATE_LIMITS.loginGlobal);
  return perIp;
}

// A successful login gives its attempt back when it was the only one in the address's window,
// so brothers signing in one after another from a shared network never pile up. After a failed
// attempt nothing is cleared: a correct brother password must not wipe guesses at the admin one.
export async function forgiveLogin(store, ipHash, attempt) {
  if (attempt.count <= 1) await store.rateLimit.clear(loginKey(ipHash));
}
