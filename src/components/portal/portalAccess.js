/*
  The portal's shared password, kept as a SHA-256 hash so it can't be read off this file.

  This is a courtesy gate, not security: the site has no server, the repository is public and
  a short password can be guessed. Never put anything in the portal that must stay private.

  To change the password, write it in lowercase without spaces and replace PASSWORD_HASH with
  the output of:
    node -e 'console.log(require("crypto").createHash("sha256").update("newpassword").digest("hex"))'
  Everyone is asked for the new password on their next visit.
*/
export const PASSWORD_HASH = "34c5918e0f1f8cec0c49add27157c5536a78acefcc806e7a58a898b24fd01652";

export const ACCESS_KEY = "ent-portal-access";
const PROFILE_KEY = "ent-portal-profile";

// Storage can be blocked (private windows, strict settings): the portal still works, it just
// doesn't remember the visitor.
function read(key) {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function write(key, value) {
  try {
    if (value === null) localStorage.removeItem(key);
    else localStorage.setItem(key, value);
  } catch {
    // Nothing to remember it in.
  }
}

async function sha256(text) {
  const bytes = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return Array.from(new Uint8Array(bytes), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

export const isSignedIn = () => read(ACCESS_KEY) === PASSWORD_HASH;

/** Capitals and spaces in the password don't matter. */
export async function signIn(password) {
  const hash = await sha256(password.toLowerCase().replace(/\s+/g, ""));
  if (hash !== PASSWORD_HASH) return false;
  write(ACCESS_KEY, hash);
  return true;
}

export function signOut() {
  write(ACCESS_KEY, null);
  write(PROFILE_KEY, null);
}

export const savedProfile = () => read(PROFILE_KEY) ?? "";
export const saveProfile = (name) => write(PROFILE_KEY, name || null);
