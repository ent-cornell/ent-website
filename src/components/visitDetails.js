/**
 * The page view as it is sent: without what someone typed in a search or chose in a filter, or
 * the spot on the page. Only utm_ parameters stay, which say what post or poster a link was on.
 */
export function withoutDetails(event) {
  const url = new URL(event.url);
  for (const key of [...url.searchParams.keys()]) {
    if (!key.startsWith("utm_")) url.searchParams.delete(key);
  }
  url.hash = "";
  return { ...event, url: url.toString() };
}
