// GET /health → { ok, db }. Needs no header or session, and never throws. 200 only when the
// configuration is complete and Postgres answers with the newest migration applied; otherwise
// 503, with db: false for a database that is down, slow or behind the code, so a monitor can go
// by the status alone.
const PING_TIMEOUT_MS = 3000;

function withTimeout(promise, ms) {
  let timer;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error("timeout")), ms);
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

export async function getHealth(ctx) {
  if (ctx.config.errors.length > 0) return { status: 503, body: { ok: false, db: false } };
  let db = false;
  try {
    const store = await ctx.getStore();
    const result = await withTimeout(store.ping(), PING_TIMEOUT_MS);
    db = result?.ok === true;
  } catch {
    db = false;
  }
  return { status: db ? 200 : 503, body: { ok: true, db } };
}
