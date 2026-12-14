// Invite codes: the short form of a member invite, for people to type after they sign in with
// Google instead of opening the link. 8 characters from Crockford's base32 (digits and capital
// letters without I, L, O and U), shown as XXXX-XXXX. A code is matched without regard to case,
// hyphens or spaces, and Crockford's look-alikes are read as the digits they stand for (O as 0,
// I and L as 1). 40 random bits are too few to store as a plain SHA-256, which anyone with a
// copy of the database could reverse by trying every code, so only an HMAC keyed with the
// session secret is stored; rotating PORTAL_SESSION_SECRET stops the codes made before it.
import { createHmac, randomInt } from "node:crypto";

const ALPHABET = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";
const LENGTH = 8;
// Spaces and dashes of any kind (the katakana long mark too, which some keyboards give for a
// hyphen), and the invisible characters copy-paste can bring along: zero-width spaces and
// joiners, the word joiner, the byte order mark and the soft hyphen.
const SEPARATORS = /[\s\-‐-―−ー\u00AD\u200B-\u200D\u2060\uFEFF]/g;
const NOT_ASCII = /[^\x20-\x7E]/;
const LOOK_ALIKES = { O: "0", I: "1", L: "1" };
const NORMALIZED = new RegExp(`^[${ALPHABET}]{${LENGTH}}$`);

// A new code, as people see it: "XXXX-XXXX".
export function newInviteCode() {
  let out = "";
  for (let index = 0; index < LENGTH; index += 1) out += ALPHABET[randomInt(ALPHABET.length)];
  return `${out.slice(0, 4)}-${out.slice(4)}`;
}

// The 8 characters a typed code stands for, or null when it can't be a code. NFKC first turns
// full-width characters (from an Asian-language keyboard) into plain ones. Anything left that
// isn't plain ASCII is no code, so letters that only become one when upper-cased (a dotless i)
// don't pass.
export function normalizeInviteCode(text) {
  if (typeof text !== "string" || text.length > 40) return null;
  const stripped = text.normalize("NFKC").replace(SEPARATORS, "");
  if (NOT_ASCII.test(stripped)) return null;
  const code = stripped.toUpperCase().replace(/[OIL]/g, (letter) => LOOK_ALIKES[letter]);
  return NORMALIZED.test(code) ? code : null;
}

// What the store keeps for a code: an HMAC-SHA256 in hex, keyed with the session secret and
// labeled so it can't match any other digest made with that secret.
export function inviteCodeHash(secret, code) {
  const normalized = normalizeInviteCode(code);
  if (!normalized) throw new Error("not an invite code");
  return createHmac("sha256", secret).update(`invite-code:${normalized}`).digest("hex");
}
