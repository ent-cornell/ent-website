// Building responses. Every response carries nosniff and a same-origin referrer policy and is
// never cached (photos excepted); JSON responses also get a CSP that forbids everything, since
// no browser should ever render them as a page.
const JSON_CSP = "default-src 'none'; frame-ancestors 'none'";

const BASE_HEADERS = {
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "same-origin",
};

function buildHeaders(base, extra, cookies) {
  const headers = new Headers(base);
  for (const [name, value] of Object.entries(extra ?? {})) headers.set(name, value);
  for (const cookie of cookies ?? []) headers.append("Set-Cookie", cookie);
  return headers;
}

export function jsonResponse(status, body, { headers, cookies } = {}) {
  const base = {
    ...BASE_HEADERS,
    "Cache-Control": "no-store",
    "Content-Type": "application/json; charset=utf-8",
    "Content-Security-Policy": JSON_CSP,
  };
  return new Response(JSON.stringify(body), {
    status,
    headers: buildHeaders(base, headers, cookies),
  });
}

export function emptyResponse(status, { headers, cookies } = {}) {
  const base = { ...BASE_HEADERS, "Cache-Control": "no-store" };
  return new Response(null, { status, headers: buildHeaders(base, headers, cookies) });
}

export function bytesResponse(
  status,
  bytes,
  { contentType, cacheControl = "no-store", headers, cookies } = {},
) {
  const base = { ...BASE_HEADERS, "Cache-Control": cacheControl, "Content-Type": contentType };
  return new Response(bytes, { status, headers: buildHeaders(base, headers, cookies) });
}

// The JSON body of an error: { error: { code, message, fields? } }.
export function errorBody(error) {
  const body = { code: error.code, message: error.message };
  if (error.fields && Object.keys(error.fields).length > 0) body.fields = error.fields;
  return { error: body };
}
