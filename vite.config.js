import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { pagesPlugin } from "./scripts/page-html.mjs";

export default defineConfig({
  plugins: [react(), pagesPlugin()],
  server: {
    port: 3000,
    // The portal's public feeds, as the rewrite in vercel.json serves them in production.
    proxy: {
      "/api/portal/public": { target: "https://portal.entcornell.com", changeOrigin: true },
    },
  },
  test: {
    environment: "jsdom",
    setupFiles: ["./src/test/setup.js"],
  },
});
