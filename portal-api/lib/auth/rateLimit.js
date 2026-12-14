// Rate limits over store.rateLimit, which counts hits in a fixed window per key.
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

// A password login counts before the password is checked, so a blocked address is refused
// whether or not its guess is right, and many guesses sent at once can't all slip past the
// counter. The per-address limit comes first, so a blocked address stops using up the global
// budget; when the global one refuses, the address gets its attempt back.
export async function beginLogin(store, ipHash) {
  await takeAttempt(store, loginKey(ipHash), RATE_LIMITS.loginPerIp);
  try {
    await takeAttempt(store, LOGIN_GLOBAL_KEY, RATE_LIMITS.loginGlobal);
  } catch (error) {
    await store.rateLimit.refund(loginKey(ipHash));
    throw error;
  }
}

// A successful login gives back exactly the attempt it took, so only failures count: brothers
// signing in one after another from a shared network never pile up, and a correct brother
// password never wipes earlier guesses at the admin one.
export async function refundLogin(store, ipHash) {
  await store.rateLimit.refund(loginKey(ipHash));
  await store.rateLimit.refund(LOGIN_GLOBAL_KEY);
}
