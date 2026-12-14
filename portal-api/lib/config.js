// Configuration from the environment. Problems are reported by variable name only (never the
// value) in `errors`, which make every request but /health answer 500, and `warnings`, which
// are fine for local development.
//
//   PORTAL_PASSWORD_HASH        scrypt hash of the brother password (required on Vercel)
//   PORTAL_ADMIN_PASSWORD_HASH  scrypt hash of the admin password (optional)
//   PORTAL_SESSION_SECRET       at least 32 bytes, signs sessions (required on Vercel)
//   GOOGLE_CLIENT_ID            the OAuth client of "Sign in with Google" (optional)
//   PORTAL_ALLOWED_ORIGINS      comma-separated origins allowed to write
//   PORTAL_PUBLIC_URL           the site's address, for invite links
//   DATABASE_URL                Postgres (required on Vercel, over TLS unless it is on the
//                               same machine; the local container otherwise)
//   CRON_SECRET                 what Vercel Cron sends to GET /cron/backup (optional; at
//                               least 16 characters, or the backup refuses every request)
import { randomBytes } from "node:crypto";
import { parsePasswordHash } from "./auth/password.js";
import { DEFAULT_DATABASE_URL } from "./store/pool.js";

const DEFAULT_PUBLIC_URL = "https://www.entcornell.com";
const DEFAULT_ORIGINS = ["https://www.entcornell.com", "https://entcornell.com"];
const LOCAL_ORIGINS = ["http://localhost:3000", "http://127.0.0.1:3000"];
const MIN_SECRET_BYTES = 32;
const MIN_CRON_SECRET_LENGTH = 16;

function normalizeOrigin(value) {
  return value.trim().replace(/\/+$/, "").toLowerCase();
}

function parseUrl(value) {
  try {
    const url = new URL(value);
    return url.protocol === "https:" || url.protocol === "http:" ? url : null;
  } catch {
    return null;
  }
}

function sessionSecret(read, onVercel, problems) {
  const secret = read("PORTAL_SESSION_SECRET");
  if (secret) {
    if (Buffer.byteLength(secret, "utf8") < MIN_SECRET_BYTES) {
      problems.errors.push("PORTAL_SESSION_SECRET");
    }
    return secret;
  }
  if (onVercel) {
    problems.errors.push("PORTAL_SESSION_SECRET");
    return "";
  }
  // Local development without a secret: sessions last until the server restarts.
  problems.warnings.push("PORTAL_SESSION_SECRET");
  return randomBytes(32).toString("base64url");
}

const LOOPBACK_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]", ""]);
// sslmode values pg turns into TLS with the server's certificate checked.
const VERIFIED_TLS = new Set(["prefer", "require", "verify-ca", "verify-full"]);

// True when a connection string would send the password and member data in the clear, or over
// TLS without checking the certificate, to another machine: no sslmode, disable, allow or
// no-verify. A host on this machine, or a Unix socket, needs no TLS.
function unencryptedDatabase(connectionString) {
  let url;
  try {
    url = new URL(connectionString);
  } catch {
    return true;
  }
  if (LOOPBACK_HOSTS.has(url.hostname) || url.searchParams.get("host")?.startsWith("/")) {
    return false;
  }
  const ssl = url.searchParams.get("ssl");
  if (!url.searchParams.has("sslmode") && (ssl === "true" || ssl === "1")) return false;
  return !VERIFIED_TLS.has(url.searchParams.get("sslmode") ?? "");
}

function passwordHash(read, name, { required }, problems) {
  const hash = read(name);
  if (!hash) {
    if (required) problems.errors.push(name);
    return null;
  }
  if (!parsePasswordHash(hash)) problems.errors.push(name);
  return hash;
}

export function loadConfig(env = process.env) {
  const onVercel = Boolean(env.VERCEL);
  const problems = { errors: [], warnings: [] };
  const read = (name) => (typeof env[name] === "string" ? env[name].trim() : "");

  let databaseUrl = read("DATABASE_URL");
  // On Vercel the database is always across a network: it must be reached over checked TLS.
  if (onVercel && (!databaseUrl || unencryptedDatabase(databaseUrl))) {
    problems.errors.push("DATABASE_URL");
  }
  if (!databaseUrl && !onVercel) databaseUrl = DEFAULT_DATABASE_URL;

  const brotherHash = passwordHash(read, "PORTAL_PASSWORD_HASH", { required: onVercel }, problems);
  if (!brotherHash && !onVercel) problems.warnings.push("PORTAL_PASSWORD_HASH");

  const listed = read("PORTAL_ALLOWED_ORIGINS").split(",").map(normalizeOrigin).filter(Boolean);
  const origins = listed.length > 0 ? listed : DEFAULT_ORIGINS;

  const publicUrlText = read("PORTAL_PUBLIC_URL");
  const publicUrl = publicUrlText ? parseUrl(publicUrlText) : new URL(DEFAULT_PUBLIC_URL);
  if (!publicUrl) problems.errors.push("PORTAL_PUBLIC_URL");

  return Object.freeze({
    onVercel,
    databaseUrl: databaseUrl || null,
    sessionSecret: sessionSecret(read, onVercel, problems),
    passwordHash: brotherHash,
    adminPasswordHash: passwordHash(read, "PORTAL_ADMIN_PASSWORD_HASH", {}, problems),
    googleClientId: read("GOOGLE_CLIENT_ID") || null,
    cronSecret: read("CRON_SECRET").length >= MIN_CRON_SECRET_LENGTH ? read("CRON_SECRET") : null,
    allowedOrigins: onVercel ? origins : [...new Set([...origins, ...LOCAL_ORIGINS])],
    publicUrl: (publicUrl?.href ?? DEFAULT_PUBLIC_URL).replace(/\/+$/, ""),
    errors: problems.errors,
    warnings: problems.warnings,
  });
}
