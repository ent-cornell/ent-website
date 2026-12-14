// Fixed-window counters, one row per key (for example "login:ip:<ip hash>" or
// "login:global"). A window starts at a key's first hit and lasts windowSeconds, at most a day;
// the next hit after it ends starts a new window at 1. Rows whose window started more than two
// days ago are over and are deleted whenever a new window starts, so keys from addresses that
// came once don't pile up.
import { invalid } from "./errors.js";

const MAX_WINDOW_SECONDS = 24 * 60 * 60;

function checkOptions({ windowSeconds, max } = {}) {
  if (!Number.isInteger(windowSeconds) || windowSeconds < 1 || windowSeconds > MAX_WINDOW_SECONDS) {
    throw invalid("windowSeconds is a whole number of seconds.", { field: "windowSeconds" });
  }
  if (!Number.isInteger(max) || max < 1) throw invalid("max is a whole number.", { field: "max" });
}

// A hit's `window` names the window it was counted in (the window's start in microseconds, as a
// string). Refunds need it, so a refund never comes off a later window.
function checkWindow(window) {
  if (typeof window !== "string" || !/^\d{1,20}$/.test(window)) {
    throw invalid("window is the window of the hit being refunded.", { field: "window" });
  }
}

function result(count, retryAfter, allowed, window) {
  return { allowed, count, retryAfterSeconds: allowed ? 0 : Math.max(1, retryAfter), window };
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
           as "retryAfter",
         (extract(epoch from r.window_start) * 1000000)::bigint::text as "window"`,
      [key, options.windowSeconds],
    );
    const { count, retryAfter, window } = rows[0];
    if (count === 1) {
      await ctx.query("delete from rate_limits where window_start < now() - interval '2 days'");
    }
    return result(count, retryAfter, count <= options.max, window);
  }

  // Gives back one hit, never going below zero, and only to the window it was counted in
  // (`window` from that hit's result). The API counts a login before it checks the password and
  // refunds it when the password was right, so only failures stay counted. When another request
  // opened a new window in between, the refund is dropped instead of erasing one of the new
  // window's failures.
  async function refund(key, window) {
    checkWindow(window);
    await ctx.query(
      "update rate_limits set count = count - 1 where key = $1 and count > 0 " +
        "and (extract(epoch from window_start) * 1000000)::bigint = $2::bigint",
      [key, window],
    );
  }

  async function clear(key) {
    await ctx.query("delete from rate_limits where key = $1", [key]);
  }

  return { hit, refund, clear };
}
