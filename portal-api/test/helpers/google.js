// Google ID tokens for tests: a local RS256 key pair and its JWKS stand in for Google's, so no
// test reaches the network. createGoogle() returns what createHandler({ google }) takes plus a
// token factory.
import { SignJWT, createLocalJWKSet, exportJWK, exportSPKI, generateKeyPair } from "jose";

export const TEST_ISSUER = "https://accounts.google.com";
const KEY_ID = "test-key";

export async function createGoogle({ audience, now }) {
  const { publicKey, privateKey } = await generateKeyPair("RS256");
  const jwk = { ...(await exportJWK(publicKey)), kid: KEY_ID, alg: "RS256", use: "sig" };
  const jwks = createLocalJWKSet({ keys: [jwk] });
  const seconds = () => Math.floor(now().getTime() / 1000);

  // A signed ID token. `claims` adds or replaces payload claims (sub, email, name, picture,
  // email_verified); `options` changes the issuer, audience, times or signing key.
  function idToken(claims = {}, options = {}) {
    const issuedAt = options.issuedAt ?? seconds();
    return new SignJWT({ email_verified: true, ...claims })
      .setProtectedHeader({ alg: options.alg ?? "RS256", kid: KEY_ID })
      .setIssuer(options.issuer ?? TEST_ISSUER)
      .setAudience(options.audience ?? audience)
      .setIssuedAt(issuedAt)
      .setExpirationTime(issuedAt + (options.lifetime ?? 3600))
      .sign(options.key ?? privateKey);
  }

  // A token for a Google user: sub and email are required, the name defaults to the email.
  function tokenFor({ sub, email, name = email, ...rest }, options) {
    return idToken({ sub, email, name, ...rest }, options);
  }

  // The public key as PEM: what an algorithm-confusion attack would use as an HS256 secret.
  const publicKeyPem = await exportSPKI(publicKey);

  return { jwks, issuer: [TEST_ISSUER, "accounts.google.com"], idToken, tokenFor, publicKeyPem };
}
