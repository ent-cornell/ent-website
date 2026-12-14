// Password hashes in the format the production environment already uses:
//   scrypt:N:r:p:<salt base64url>:<hash base64url>
// with a 32-byte key and the password normalized to NFKC, so a password typed on a phone (which
// may compose characters differently) still matches.
import { randomBytes, scrypt as scryptCallback, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";

const scrypt = promisify(scryptCallback);

const KEY_LENGTH = 32;
const MAX_MEMORY = 64 * 1024 * 1024;
const BASE64URL = /^[A-Za-z0-9_-]+$/;

// 32 MiB per hash: slow enough to make guessing expensive, well under the 64 MiB cap.
const DEFAULT_SCRYPT = { N: 2 ** 15, r: 8, p: 1 };

function isPowerOfTwo(value) {
  return Number.isSafeInteger(value) && value > 1 && (value & (value - 1)) === 0;
}

// What OpenSSL's scrypt needs, which node checks against maxmem: the V array, 128·r·(N+2)
// bytes, plus the B blocks, 128·r·p. A hash that needs more could never be checked, so every
// login would fail with an error; it is refused when it is read instead.
const scryptMemory = (N, r, p) => 128 * r * (N + 2) + 128 * r * p;

// The parts of a stored hash, or null when it isn't one this module can check.
export function parsePasswordHash(stored) {
  if (typeof stored !== "string") return null;
  const parts = stored.split(":");
  if (parts.length !== 6 || parts[0] !== "scrypt") return null;
  const [N, r, p] = parts.slice(1, 4).map(Number);
  const [salt, hash] = parts.slice(4);
  if (!isPowerOfTwo(N) || N > 2 ** 20) return null;
  if (!Number.isSafeInteger(r) || r < 1 || r > 32 || !Number.isSafeInteger(p) || p < 1 || p > 16) {
    return null;
  }
  if (scryptMemory(N, r, p) > MAX_MEMORY || !BASE64URL.test(salt) || !BASE64URL.test(hash)) {
    return null;
  }
  const hashBytes = Buffer.from(hash, "base64url");
  if (hashBytes.length !== KEY_LENGTH) return null;
  return { N, r, p, salt: Buffer.from(salt, "base64url"), hash: hashBytes };
}

function derive(password, salt, { N, r, p }) {
  return scrypt(password.normalize("NFKC"), salt, KEY_LENGTH, { N, r, p, maxmem: MAX_MEMORY });
}

export async function hashPassword(password, params = DEFAULT_SCRYPT) {
  const { N, r, p } = { ...DEFAULT_SCRYPT, ...params };
  const salt = randomBytes(16);
  const key = await derive(password, salt, { N, r, p });
  return [
    "scrypt",
    N,
    r,
    p,
    salt.toString("base64url"),
    Buffer.from(key).toString("base64url"),
  ].join(":");
}

export async function verifyPassword(password, stored) {
  const parsed = parsePasswordHash(stored);
  if (!parsed || typeof password !== "string") return false;
  const key = Buffer.from(await derive(password, parsed.salt, parsed));
  return timingSafeEqual(key, parsed.hash);
}
