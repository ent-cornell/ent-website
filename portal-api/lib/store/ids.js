import { randomInt } from "node:crypto";

const ALPHABET = "abcdefghijklmnopqrstuvwxyz0123456789";

// `a_k3x9m2q7wd`: a prefix and 10 random characters, the same shape as record ids
// (ID_PATTERN in lib/schema.js). Accounts use "a", invites "inv".
export function randomId(prefix) {
  let suffix = "";
  for (let index = 0; index < 10; index += 1) {
    suffix += ALPHABET[randomInt(ALPHABET.length)];
  }
  return `${prefix}_${suffix}`;
}
