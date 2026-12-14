import { useCallback, useEffect, useState } from "react";
import { api, waitMessage } from "./api";

/** What to tell someone about a failed call: the API's own words, or how long to wait. */
export function errorText(error) {
  return error.code === "rate_limited" ? waitMessage(error) : error.message;
}

/** What the API said about one field of a form, or null. */
export function fieldError(error, name) {
  return error?.fields?.[name] ?? null;
}

/**
 * GETs a path when the page opens: { value, error, retry, set }. `set(update)` changes the
 * value in place after a write, so the list doesn't have to load again.
 */
export function useLoad(path) {
  const [state, setState] = useState({ value: null, error: null });

  // `isLive` says whether the page still wants the answer.
  const run = useCallback(
    (isLive = () => true) =>
      api.get(path).then(
        (value) => isLive() && setState({ value, error: null }),
        (error) => isLive() && setState({ value: null, error }),
      ),
    [path],
  );

  useEffect(() => {
    let live = true;
    run(() => live);
    return () => {
      live = false;
    };
  }, [run]);

  const retry = useCallback(() => {
    setState((current) => ({ ...current, error: null }));
    run();
  }, [run]);
  const set = useCallback(
    (update) => setState((current) => ({ ...current, value: update(current.value) })),
    [],
  );
  return { ...state, retry, set };
}

/** "Dec 13, 2026", or "Dec 13, 2026, 4:05 PM" with the time. Empty for no date. */
export function shortDate(iso, { time = false } = {}) {
  if (!iso) return "";
  const options = { month: "short", day: "numeric", year: "numeric" };
  if (time) Object.assign(options, { hour: "numeric", minute: "2-digit" });
  return new Date(iso).toLocaleString("en-US", options);
}
