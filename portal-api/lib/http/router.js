// Matches a route (the path after /api/portal, without slashes at either end) against a table of
// { method, path } entries. A path segment starting with ":" captures one segment, and
// `paramTests` can restrict what a capture accepts (":collection" only takes collection names).
// Unknown paths are a 404; a known path with another method is a 405 with the methods it allows.
const METHOD_ORDER = ["GET", "POST", "PUT", "PATCH", "DELETE"];

export function compileRoutes(routes) {
  return routes.map((route) => ({
    ...route,
    segments: route.path === "" ? [] : route.path.split("/"),
  }));
}

function capture(segments, parts, paramTests) {
  if (segments.length !== parts.length) return null;
  const params = {};
  for (let index = 0; index < segments.length; index += 1) {
    const segment = segments[index];
    const part = parts[index];
    if (!segment.startsWith(":")) {
      if (segment !== part) return null;
      continue;
    }
    const name = segment.slice(1);
    const test = paramTests[name];
    if (!part || (test && !test(part))) return null;
    params[name] = part;
  }
  return params;
}

// Returns { status: 200, entry, params, allow }, { status: 405, allow } or { status: 404 }.
export function matchRoute(table, route, method, paramTests = {}) {
  const parts = route === "" ? [] : route.split("/");
  const allowed = new Set();
  let found = null;
  for (const entry of table) {
    const params = capture(entry.segments, parts, paramTests);
    if (!params) continue;
    allowed.add(entry.method);
    if (!found && entry.method === method) found = { entry, params };
  }
  if (allowed.size === 0) return { status: 404, allow: [] };
  const allow = [...METHOD_ORDER.filter((name) => allowed.has(name)), "OPTIONS"];
  return found ? { status: 200, allow, ...found } : { status: 405, allow };
}
