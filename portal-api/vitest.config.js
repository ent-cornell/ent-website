import { defineConfig } from "vitest/config";
import { TEST_DATABASE_URL, assertTestDatabase } from "./test/test-database.js";

// npm test runs two projects. "api" tests the HTTP layer on the in-memory store and needs
// nothing else (npx vitest run --project api). "db" tests the store, the scripts and the whole
// API end to end on Postgres, so it needs the container (npm run db:up): its global setup
// creates and migrates ent_portal_test, every file sees that as DATABASE_URL, and the dev
// database ent_portal is never touched.
export default defineConfig({
  test: {
    projects: [
      {
        test: {
          name: "api",
          environment: "node",
          include: ["test/api/**/*.test.js"],
        },
      },
      {
        test: {
          name: "db",
          environment: "node",
          include: ["test/store/**/*.test.js", "test/e2e/**/*.test.js", "test/scripts.test.js"],
          globalSetup: ["./test/global-setup.js"],
          env: { DATABASE_URL: assertTestDatabase(TEST_DATABASE_URL) },
          // The files share one database and empty it between cases, so they take turns.
          fileParallelism: false,
          hookTimeout: 30_000,
        },
      },
    ],
  },
});
