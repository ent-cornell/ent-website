// The client's IP, for rate limits and the audit log. Vercel sets x-real-ip and
// x-vercel-forwarded-for itself; x-forwarded-for is the fallback for the local dev server.
// Headers a client can forge on Vercel (cf-connecting-ip, true-client-ip, x-client-ip) and
// x-vercel-is-internal-rewrite are never read.
import { createHmac } from "node:crypto";
import { isIPv4, isIPv6 } from "node:net";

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

// The groups of an IPv6 address, written out: "2001:db8::1" → 8 groups. An embedded IPv4
// address at the end counts as two.
function ipv6Groups(ip) {
  const [head, tail] = ip.split("::");
  const parts = (text) => (text ? text.split(":") : []);
  const width = (list) => list.reduce((sum, part) => sum + (part.includes(".") ? 2 : 1), 0);
  const left = parts(head);
  const right = tail === undefined ? [] : parts(tail);
  const zeros = Math.max(0, 8 - width(left) - width(right));
  return [...left, ...Array(zeros).fill("0"), ...right];
}

// The network an address belongs to, for counting. A home or phone usually gets a whole IPv6
// /64, so each of its addresses must count as the same client, or a limit per address would
// allow a guess per address. IPv4 (and IPv4-mapped IPv6) addresses stand for themselves.
function addressGroup(ip) {
  const address = ip.replace(/^\[|\]$/g, "").replace(/%.*$/, "");
  if (!isIPv6(address)) return ip;
  const mapped = /^::ffff:(\d{1,3}(?:\.\d{1,3}){3})$/i.exec(address);
  if (mapped && isIPv4(mapped[1])) return mapped[1];
  const network = ipv6Groups(address)
    .slice(0, 4)
    .map((group) => parseInt(group, 16).toString(16));
  return `${network.join(":")}::/64`;
}

// Only this keyed hash is ever stored: it groups requests from one address (one /64 for IPv6)
// without keeping it.
export function hashIp(secret, ip) {
  return createHmac("sha256", secret).update(addressGroup(ip)).digest("hex").slice(0, 32);
}
