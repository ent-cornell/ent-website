// Runs once before the test files: creates ent_portal_test when it is missing and brings it
// to the latest migration. Needs the container: npm run db:up.
import { dropDatabase, ensureDatabase, migrate } from "../db/migrate.js";
import { TEST_DATABASE_URL, assertTestDatabase } from "./test-database.js";

export default async function setup() {
  const url = assertTestDatabase(TEST_DATABASE_URL);
  try {
    await ensureDatabase(url);
  } catch (error) {
    throw new Error(
      `Cannot reach Postgres for the tests (${error.code ?? error.message}). ` +
        "Start it with: npm run db:up",
      { cause: error },
    );
  }
  try {
    await migrate({ connectionString: url });
  } catch (error) {
    if (error.code !== "migration_changed" && error.code !== "migration_missing") throw error;
    // The test database is disposable: rebuild it when a migration was edited on a branch.
    console.warn("A migration changed since ent_portal_test was built; rebuilding it.");
    await dropDatabase(url);
    await ensureDatabase(url);
    await migrate({ connectionString: url });
  }
  process.env.DATABASE_URL = url;
}
