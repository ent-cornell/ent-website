// The local dev server: the same handler as the Vercel function, on http://localhost:3001
// (PORT) under /api/portal/*. The site's Vite dev server proxies /api/portal here. Settings come
// from the environment, or from portal-api/.env.local or .env when they exist (both ignored by
// git).
//
//   npm run dev
import { existsSync } from "node:fs";
import { createServer } from "node:http";
import { join } from "node:path";
import { Readable } from "node:stream";
import { createHandler } from "./lib/app.js";
import { loadConfig } from "./lib/config.js";
import { API_PREFIX } from "./lib/http/request.js";
import { getStore } from "./lib/storeFactory.js";

function toWebRequest(req, origin) {
  const headers = new Headers();
  for (const [name, value] of Object.entries(req.headers)) {
    for (const item of Array.isArray(value) ? value : [value]) headers.append(name, item);
  }
  const hasBody = req.method !== "GET" && req.method !== "HEAD";
  return new Request(new URL(req.url, origin), {
    method: req.method,
    headers,
    body: hasBody ? Readable.toWeb(req) : undefined,
    duplex: "half",
  });
}

async function send(res, response) {
  res.statusCode = response.status;
  for (const [name, value] of response.headers) {
    if (name !== "set-cookie") res.setHeader(name, value);
  }
  // Each cookie needs its own Set-Cookie line; iterating Headers would join them with commas.
  const cookies = response.headers.getSetCookie();
  if (cookies.length > 0) res.setHeader("set-cookie", cookies);
  res.end(Buffer.from(await response.arrayBuffer()));
}

// A node:http server that hands /api/portal/* to `handle` (a Web Request in, a Web Response out)
// and answers anything else with 404. `origin` is the scheme and host the handler sees: plain-http
// localhost, so session cookies work without HTTPS.
export function createDevServer(handle, { origin = "http://localhost" } = {}) {
  return createServer(async (req, res) => {
    const path = (req.url ?? "").split("?")[0];
    if (path !== API_PREFIX && !path.startsWith(`${API_PREFIX}/`)) {
      res.statusCode = 404;
      res.end();
      return;
    }
    try {
      await send(res, await handle(toWebRequest(req, origin)));
    } catch (error) {
      console.error(`portal dev server: ${error?.code ?? error?.name ?? "error"}`);
      if (!res.headersSent) res.statusCode = 500;
      res.end();
    }
  });
}

// Only when run as `node server.js`: importing this file (the tests do) starts nothing.
if (import.meta.main) {
  for (const name of [".env.local", ".env"]) {
    const file = join(import.meta.dirname, name);
    if (existsSync(file)) process.loadEnvFile(file);
  }
  const port = Number(process.env.PORT) || 3001;
  const host = process.env.HOST || "127.0.0.1";
  const handle = createHandler({ getStore, getConfig: () => loadConfig(process.env) });
  createDevServer(handle, { origin: `http://localhost:${port}` }).listen(port, host, () => {
    process.stdout.write(`Portal API on http://${host}:${port}${API_PREFIX}\n`);
  });
}
