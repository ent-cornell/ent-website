// npm run hash-password: prints the scrypt hash of a password, in the format
// PORTAL_PASSWORD_HASH and PORTAL_ADMIN_PASSWORD_HASH take, made by the same code that checks
// sign-ins (lib/auth/password.js). It asks twice without echoing the password, or reads it
// from a pipe. Prompts go to stderr, so stdout carries the hash alone.
import { createInterface } from "node:readline/promises";
import { Writable } from "node:stream";
import { hashPassword } from "../lib/auth/password.js";
import { LIMITS } from "../lib/schema.js";
import { out, reportError } from "./cli.js";

// readline echoes typing through its output stream; muting that stream after the prompt hides
// the password.
async function askHidden(question) {
  let muted = false;
  const output = new Writable({
    write(chunk, encoding, done) {
      if (!muted) process.stderr.write(chunk, encoding);
      done();
    },
  });
  const prompt = createInterface({ input: process.stdin, output, terminal: true });
  const answer = prompt.question(question);
  muted = true;
  try {
    return await answer;
  } finally {
    prompt.close();
    process.stderr.write("\n");
  }
}

async function readPiped() {
  const chunks = [];
  for await (const chunk of process.stdin) chunks.push(chunk);
  return Buffer.concat(chunks)
    .toString("utf8")
    .replace(/\r?\n$/, "");
}

async function readPassword() {
  if (!process.stdin.isTTY) return readPiped();
  const password = await askHidden("Password: ");
  if ((await askHidden("Same password again: ")) !== password) {
    throw new Error("The two passwords are different.");
  }
  return password;
}

try {
  const password = await readPassword();
  if (password.length < LIMITS.minPasswordLength) {
    throw new Error(`Use at least ${LIMITS.minPasswordLength} characters.`);
  }
  out(await hashPassword(password));
} catch (error) {
  reportError(error);
}
