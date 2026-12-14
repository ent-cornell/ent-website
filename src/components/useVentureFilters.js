import { useRef } from "react";
import { useSearchParams } from "react-router-dom";
import { filterParams, readFilters } from "./portal/ventureFilters";

/**
 * The venture filters in the address, and `change`, which takes the fields that change. React
 * Router applies a change in a transition, so a change made right after another, before the
 * address shows the first, builds on it rather than on the last render's filters.
 */
export function useVentureFilters(sorts) {
  const [params, setParams] = useSearchParams();
  const filters = readFilters(params, sorts);
  // The filters of the last change, with the address they were built on.
  const pending = useRef(null);
  const change = (next) => {
    const base = pending.current?.params === params ? pending.current.filters : filters;
    const merged = { ...base, ...next };
    pending.current = { params, filters: merged };
    setParams(filterParams(merged, sorts), { replace: true });
  };
  return [filters, change];
}
