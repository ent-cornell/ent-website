// The client's IP, for rate limits and the audit log. Vercel sets x-real-ip and
// x-vercel-forwarded-for itself; x-forwarded-for is the fallback for the local dev server.
// Headers a client can forge on Vercel (cf-connecting-ip, true-client-ip, x-client-ip) and
// x-vercel-is-internal-rewrite are never read.
import { createHmac } from "node:crypto";

const MAX_LENGTH = 100;

function first(value) {
  return (value ?? "").split(",")[0].trim().slice(0, MAX_LENGTH);
}

export function clientIp(headers) {
  return (
    first(headers.get("x-real-ip")) ||
    first(headers.get("x-vercel-forwarded-for")) ||
    first(headers.get("x-forwarded-for")) ||
    "local"
  );
}

// Only this keyed hash is ever stored: it groups requests from one address without keeping it.
export function hashIp(secret, ip) {
  return createHmac("sha256", secret).update(ip).digest("hex").slice(0, 32);
}
