import { defineConfig } from "vite";
import { configDefaults } from "vitest/config";
import react from "@vitejs/plugin-react";

export default defineConfig({
  plugins: [react()],
  server: {
    port: 3000,
    // The brothers portal API (`npm run dev` in portal-api) answers on the site's own origin
    // in development, as the /api/portal rewrite will in production.
    proxy: { "/api/portal": "http://localhost:3001" },
  },
  test: {
    environment: "jsdom",
    setupFiles: ["./src/test/setup.js"],
    // portal-api runs its own tests, in node and on Postgres (see portal-api/README.md).
    exclude: [...configDefaults.exclude, "portal-api/**"],
  },
});
