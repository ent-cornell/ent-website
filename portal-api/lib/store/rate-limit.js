// Fixed-window counters, one row per key (for example "login:<ip hash>" or "login:all").
// A window starts at a key's first hit and lasts windowSeconds; the next hit after it ends
// starts a new window at 1.
import { invalid } from "./errors.js";

function checkOptions({ windowSeconds, max } = {}) {
  if (!Number.isInteger(windowSeconds) || windowSeconds < 1) {
    throw invalid("windowSeconds is a whole number of seconds.", { field: "windowSeconds" });
  }
  if (!Number.isInteger(max) || max < 1) throw invalid("max is a whole number.", { field: "max" });
}

function result(count, retryAfter, allowed) {
  return { allowed, count, retryAfterSeconds: allowed ? 0 : Math.max(1, retryAfter) };
}

export function rateLimitMethods(ctx) {
  // One upsert, so concurrent hits on a key each count once. The SET expressions read the
  // old row; RETURNING reads the new one.
  async function hit(key, options) {
    checkOptions(options);
    const { rows } = await ctx.query(
      `insert into rate_limits as r (key, window_start, count) values ($1, now(), 1)
       on conflict (key) do update set
         window_start = case when r.window_start + make_interval(secs => $2) <= now()
                             then now() else r.window_start end,
         count = case when r.window_start + make_interval(secs => $2) <= now()
                      then 1 else r.count + 1 end
       returning r.count,
         ceil(extract(epoch from r.window_start + make_interval(secs => $2) - now()))::integer
           as "retryAfter"`,
      [key, options.windowSeconds],
    );
    const { count, retryAfter } = rows[0];
    return result(count, retryAfter, count <= options.max);
  }

  // The state without counting a hit: whether one more attempt would be allowed. Lets the
  // API turn away a blocked IP before it checks a password, so a correct guess made while
  // blocked does not get through.
  async function peek(key, options) {
    checkOptions(options);
    const { rows } = await ctx.query(
      `select count,
         ceil(extract(epoch from window_start + make_interval(secs => $2) - now()))::integer
           as "retryAfter"
       from rate_limits
       where key = $1 and window_start + make_interval(secs => $2) > now()`,
      [key, options.windowSeconds],
    );
    if (!rows[0]) return result(0, 0, true);
    const { count, retryAfter } = rows[0];
    return result(count, retryAfter, count < options.max);
  }

  async function clear(key) {
    await ctx.query("delete from rate_limits where key = $1", [key]);
  }

  return { hit, peek, clear };
}
