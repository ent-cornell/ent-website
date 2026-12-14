// The Vercel Blob client the backups use: @vercel/blob's put, list and del, loaded on first use
// so requests that never back up don't pay for it. On Vercel the SDK signs in with the project's
// OIDC token, or BLOB_READ_WRITE_TOKEN when no OIDC token is present.
let client = null;

export async function getBlob() {
  if (!client) {
    const { put, list, del } = await import("@vercel/blob");
    client = { put, list, del };
  }
  return client;
}
