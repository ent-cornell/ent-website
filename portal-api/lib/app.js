// The request pipeline shared by the Vercel function (api/router.js), the local dev server
// (server.js) and the tests: route → X-ENT-Portal and Origin checks → configuration → session →
// access level → body → handler → response with the security headers.
//
//   const handle = createHandler({ getStore, getConfig });
//   const response = await handle(request); // a Web Request in, a Web Response out
//
// Dependencies are injected: getStore({ connectionString }) resolves the store, getConfig()
// returns lib/config.js's result (read once), now() is the clock, google { jwks, issuer }
// replaces Google's keys in tests and getBlob() resolves the backups' blob client.
import { accessError, isAdmin } from "./access.js";
import { clientIp, hashIp } from "./auth/clientIp.js";
import { getBlob as defaultGetBlob } from "./blob.js";
import { SIGNED_OUT, resolvePrincipal } from "./auth/principal.js";
import { SESSION_COOKIE, clearSessionCookie } from "./auth/session.js";
import {
  HttpError,
  fromStoreError,
  isStoreError,
  methodNotAllowed,
  notFound,
  serverError,
} from "./http/errors.js";
import {
  isLocalHttp,
  isWriteMethod,
  readBytes,
  readJson,
  requireAllowedOrigin,
  requirePortalHeader,
  routeOf,
} from "./http/request.js";
import { bytesResponse, emptyResponse, errorBody, jsonResponse } from "./http/response.js";
import { matchRoute } from "./http/router.js";
import { PARAM_TESTS, ROUTES } from "./routes.js";
import { dayInNewYork } from "./semester.js";
import { viewFor } from "./serialize.js";

// Only codes and names are logged: never headers (Vercel adds an OIDC token), bodies or values.
function errorCode(error) {
  const code = typeof error?.code === "string" ? error.code : error?.name;
  return String(code ?? "error")
    .replace(/[^\w.-]/g, "")
    .slice(0, 60);
}

function reportConfig(config) {
  for (const name of config.errors) {
    console.error(`portal: configuration error: ${name} is missing or invalid`);
  }
  for (const name of config.warnings) {
    console.warn(`portal: ${name} is not set; fine for local development only`);
  }
}

async function appendAudit(ctx, action, { principal = ctx.principal, ...fields } = {}) {
  try {
    await ctx.store.audit.append({
      actor: principal.actor ?? null,
      accountId: principal.account?.id ?? null,
      role: principal.role ?? null,
      action,
      collection: fields.collection ?? null,
      recordId: fields.recordId ?? null,
      ipHash: ctx.ipHash,
      details: fields.details ?? null,
    });
  } catch (error) {
    // The change itself already happened; a missing audit line must not turn it into an error.
    console.error(`portal: audit append failed (${errorCode(error)})`);
  }
}

function createContext(request, url, match, deps, config) {
  const ip = clientIp(request.headers);
  const ctx = {
    request,
    url,
    params: match.params,
    query: url.searchParams,
    config,
    now: deps.now,
    google: deps.google,
    ipHash: hashIp(config.sessionSecret, ip),
    secureCookies: config.onVercel || !isLocalHttp(url),
    principal: SIGNED_OUT,
    store: null,
    body: undefined,
    getStore: () => deps.getStore({ connectionString: config.databaseUrl }),
    getBlob: deps.getBlob,
  };
  let settings = null;
  ctx.settings = () => (settings ??= ctx.store.settings.get());
  // Who a principal may see among people (viewFor in serialize.js), for filtering what a
  // response carries. The people are read once a request, and never for admins.
  let visibility = null;
  ctx.view = async (principal = ctx.principal) => {
    if (isAdmin(principal)) return viewFor(principal);
    visibility ??= ctx.store.people.visibility();
    return viewFor(principal, await visibility);
  };
  ctx.audit = (action, fields) => appendAudit(ctx, action, fields);
  return ctx;
}

// The semester update (lib/semester.js) runs before the first request of each day that uses the
// database. checked remembers the day this instance already ran it, so the day's other requests
// never ask the database; the store's own lock lets only one instance apply a day. A failed run
// is logged and the request goes on; this instance tries again on a request five minutes later.
const SEMESTER_RETRY_MS = 5 * 60 * 1000;

function semesterUpdater() {
  let checked = null;
  let pending = null;
  let retryAt = 0;
  return async function update(store, now) {
    const at = now();
    const today = dayInNewYork(at);
    if (checked === today || at.getTime() < retryAt) return;
    if (!pending) {
      pending = Promise.resolve()
        .then(() => store.people.semesterUpdate(today))
        .then((result) => {
          // busy: another instance is mid-run; the next request asks again.
          if (!result?.busy) checked = today;
        })
        .catch((error) => {
          // Wait a few minutes before this instance tries again, so a failing run doesn't
          // slow every request.
          retryAt = at.getTime() + SEMESTER_RETRY_MS;
          console.error(`portal: semester update failed (${errorCode(error)})`);
        })
        .finally(() => {
          pending = null;
        });
    }
    await pending;
  };
}

function readBody(request, entry) {
  if (entry.body === "json") return readJson(request, entry.limit);
  if (entry.body === "bytes") return readBytes(request, entry.limit);
  return undefined;
}

function withSessionCookie(cookies, state) {
  const own = cookies.some((cookie) => cookie.startsWith(`${SESSION_COOKIE}=`));
  return state.clearCookie && !own
    ? [...cookies, clearSessionCookie({ secure: state.secureCookies })]
    : cookies;
}

function toResponse(reply, state) {
  const cookies = withSessionCookie(reply.cookies ?? [], state);
  const status = reply.status ?? 200;
  if (reply.bytes) {
    return bytesResponse(status, reply.bytes, {
      contentType: reply.contentType,
      cacheControl: reply.cacheControl,
      headers: reply.headers,
      cookies,
    });
  }
  return jsonResponse(status, reply.body ?? {}, { headers: reply.headers, cookies });
}

async function dispatch(request, deps, config, state) {
  const url = new URL(request.url);
  const route = routeOf(url);
  const { method } = request;
  const match = route === null ? { status: 404 } : matchRoute(ROUTES, route, method, PARAM_TESTS);
  if (match.status === 404) throw notFound("There is no such endpoint.");
  // No CORS headers on purpose: the portal is same-origin only.
  if (method === "OPTIONS")
    return emptyResponse(204, { headers: { Allow: match.allow.join(", ") } });
  if (match.status === 405) throw methodNotAllowed(match.allow);
  const { entry } = match;
  state.pattern = entry.path;
  if (entry.header !== false) requirePortalHeader(request.headers);
  if (isWriteMethod(method)) requireAllowedOrigin(request.headers, config.allowedOrigins);
  if (config.errors.length > 0 && entry.db !== false) throw serverError();

  const ctx = createContext(request, url, match, deps, config);
  state.secureCookies = ctx.secureCookies;
  if (entry.db !== false) {
    ctx.store = await ctx.getStore();
    await deps.semesterUpdate(ctx.store, deps.now);
  }
  if (entry.session !== false && ctx.store) {
    const { principal, clear } = await resolvePrincipal(ctx);
    ctx.principal = principal;
    state.clearCookie = clear;
  }
  const denied = accessError(ctx.principal, entry.access);
  if (denied) throw denied;
  ctx.body = await readBody(request, entry);
  return toResponse(await entry.handler(ctx), state);
}

function failure(error, request, state, started) {
  let httpError = error;
  if (!(error instanceof HttpError)) {
    httpError = isStoreError(error) ? fromStoreError(error) : serverError();
  }
  if (httpError.status >= 500) {
    const route = state.pattern ?? "-";
    const elapsed = Date.now() - started;
    console.error(
      `portal: ${request.method} ${route} ${httpError.status} ${elapsed}ms ${errorCode(error)}`,
    );
  }
  return jsonResponse(httpError.status, errorBody(httpError), {
    headers: httpError.headers,
    cookies: withSessionCookie([], state),
  });
}

export function createHandler({
  getStore,
  getConfig,
  now = () => new Date(),
  google = {},
  getBlob = defaultGetBlob,
}) {
  const deps = { getStore, now, google, getBlob, semesterUpdate: semesterUpdater() };
  let config = null;
  return async function handle(request) {
    const started = Date.now();
    const state = { pattern: null, clearCookie: false, secureCookies: true };
    try {
      if (!config) {
        config = getConfig();
        reportConfig(config);
      }
      return await dispatch(request, deps, config, state);
    } catch (error) {
      return failure(error, request, state, started);
    }
  };
}
