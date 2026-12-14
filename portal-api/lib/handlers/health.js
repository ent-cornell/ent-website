// GET /health → { ok, db }. Needs no header or session, and never fails: a database that is
// down or slow is just db: false.
const PING_TIMEOUT_MS = 3000;

function withTimeout(promise, ms) {
  let timer;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error("timeout")), ms);
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

export async function getHealth(ctx) {
  if (ctx.config.errors.length > 0) return { body: { ok: false, db: false } };
  let db = false;
  try {
    const store = await ctx.getStore();
    const result = await withTimeout(store.ping(), PING_TIMEOUT_MS);
    db = result?.ok === true;
  } catch {
    db = false;
  }
  return { body: { ok: true, db } };
}
