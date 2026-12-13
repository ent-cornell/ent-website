import { defineConfig } from "vitest/config";
import { TEST_DATABASE_URL, assertTestDatabase } from "./test/test-database.js";

// Database-backed tests need the container (npm run db:up). The global setup creates and
// migrates ent_portal_test, and every test file sees it as DATABASE_URL; the dev database
// ent_portal is never touched.
export default defineConfig({
  test: {
    environment: "node",
    include: ["test/**/*.test.js"],
    globalSetup: ["./test/global-setup.js"],
    env: { DATABASE_URL: assertTestDatabase(TEST_DATABASE_URL) },
    // The files share one database and empty it between cases, so they take turns.
    fileParallelism: false,
    hookTimeout: 30_000,
  },
});
