// Ids and tokens, shared by the API and the store. Record ids follow schema.js (`p_k3x9m2q7wd`):
// the collection's prefix and 10 characters from [a-z0-9], each drawn with randomInt so every
// character is equally likely. Accounts (`a_`) and invites (`inv_`) use the same shape.
import { createHash, randomBytes, randomInt } from "node:crypto";
import { ID_PREFIX } from "./schema.js";

const ALPHABET = "abcdefghijklmnopqrstuvwxyz0123456789";
const patterns = new Map();

export const PHOTO_ID = /^[A-Za-z0-9_-]{22}$/;
export const ACCOUNT_ID = /^a_[a-z0-9]{10}$/;
export const INVITE_ID = /^inv_[a-z0-9]{10}$/;
export const INVITE_TOKEN = /^[A-Za-z0-9_-]{20,128}$/;

export function randomChars(length = 10) {
  let out = "";
  for (let index = 0; index < length; index += 1) out += ALPHABET[randomInt(ALPHABET.length)];
  return out;
}

export function prefixedId(prefix) {
  return `${prefix}_${randomChars()}`;
}

export function newRecordId(collection) {
  return prefixedId(ID_PREFIX[collection]);
}

// One collection's id pattern, so a people ref can't hold a venture id.
export function recordIdPattern(collection) {
  if (!patterns.has(collection)) {
    patterns.set(collection, new RegExp(`^${ID_PREFIX[collection]}_[a-z0-9]{10}$`));
  }
  return patterns.get(collection);
}

// 16 random bytes: 22 base64url characters.
export function newPhotoId() {
  return randomBytes(16).toString("base64url");
}

// 32 random bytes, shown once; only its SHA-256 is stored.
export function newInviteToken() {
  return randomBytes(32).toString("base64url");
}

export function sha256Hex(text) {
  return createHash("sha256").update(text).digest("hex");
}
