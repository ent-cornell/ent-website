import { Analytics } from "@vercel/analytics/react";
import { withoutDetails } from "./visitDetails";

/**
 * Counts page views with Vercel Web Analytics, without cookies. The privacy page says what it
 * records (Privacy.jsx): change both together. Only the published site counts.
 */
export default function VisitCounter() {
  return import.meta.env.PROD ? <Analytics mode="production" beforeSend={withoutDetails} /> : null;
}
