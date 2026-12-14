// Verifies the ID token Google Identity Services hands the site after "Sign in with Google".
// Production uses Google's published keys; tests pass their own `jwks` and `issuer`.
import { createRemoteJWKSet, jwtVerify } from "jose";

const GOOGLE_ISSUERS = ["https://accounts.google.com", "accounts.google.com"];
const GOOGLE_JWKS_URL = "https://www.googleapis.com/oauth2/v3/certs";

// Created once per process: jose caches the fetched keys and refreshes them when Google rotates.
const GOOGLE_JWKS = createRemoteJWKSet(new URL(GOOGLE_JWKS_URL));

export class GoogleTokenError extends Error {
  constructor(reason) {
    super(`Google token rejected: ${reason}`);
    this.name = "GoogleTokenError";
    this.reason = reason;
  }
}

function optionalText(value, max) {
  return typeof value === "string" && value.trim() ? value.trim().slice(0, max) : null;
}

function pictureUrl(value) {
  return typeof value === "string" && /^https:\/\//i.test(value) && value.length <= 500
    ? value
    : null;
}

// Returns { sub, email, name, picture, hd } for a valid token whose email Google has verified.
// hd is the Google Workspace domain of the account, null for a consumer account.
export async function verifyGoogleIdToken(
  credential,
  { audience, jwks = GOOGLE_JWKS, issuer = GOOGLE_ISSUERS, currentDate } = {},
) {
  if (!audience) throw new GoogleTokenError("not_configured");
  if (typeof credential !== "string" || !credential) throw new GoogleTokenError("missing");
  let payload;
  try {
    ({ payload } = await jwtVerify(credential, jwks, {
      issuer,
      audience,
      algorithms: ["RS256"],
      clockTolerance: 60,
      currentDate,
    }));
  } catch (error) {
    throw new GoogleTokenError(error?.code ?? "invalid");
  }
  if (payload.email_verified !== true) throw new GoogleTokenError("email_unverified");
  if (typeof payload.sub !== "string" || !payload.sub || payload.sub.length > 255) {
    throw new GoogleTokenError("missing_sub");
  }
  if (typeof payload.email !== "string" || !payload.email.includes("@")) {
    throw new GoogleTokenError("missing_email");
  }
  return {
    sub: payload.sub,
    email: payload.email.trim().toLowerCase(),
    name: optionalText(payload.name, 120),
    picture: pictureUrl(payload.picture),
    hd: optionalText(payload.hd, 255),
  };
}
