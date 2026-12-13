// Where the tests run: ent_portal_test in the local container, never the dev database
// ent_portal. TEST_DATABASE_URL can point them at another server (a CI service), as long as
// the database name ends in _test.
export const TEST_DATABASE_URL =
  process.env.TEST_DATABASE_URL || "postgres://ent:ent@127.0.0.1:5433/ent_portal_test";

export function assertTestDatabase(url) {
  let name = "";
  try {
    name = decodeURIComponent(new URL(url).pathname.slice(1));
  } catch {
    // Not a URL: falls through to the error below.
  }
  if (!name.endsWith("_test")) {
    throw new Error(
      "These tests truncate every table, so they only run against a database whose name ends " +
        "in _test. Run them from portal-api with npm test (its vitest.config.js sets it).",
    );
  }
  return url;
}
