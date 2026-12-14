// Where a venture stands on entcornell.com, from what the API sends (portal-api/README.md,
// Ventures): it shows on the public Student Ventures page once a founder ticks "Show on
// entcornell.com" (showOnSite) and an admin approves it (siteApproved, siteApprovedAt).
import { approvalNameKey, cleanText } from "../../../portal-api/lib/schema.js";

/** "shown", "waiting" (ticked, no approval yet) or "off". */
export function siteStatus(venture) {
  if (!venture?.showOnSite) return "off";
  return venture.siteApproved ? "shown" : "waiting";
}

export const isWaiting = (venture) => siteStatus(venture) === "waiting";

/** On show and approved, then changed since: what an admin may want to look at again. */
export function changedSinceApproval(venture) {
  if (siteStatus(venture) !== "shown" || !venture.siteApprovedAt || !venture.updatedAt) {
    return false;
  }
  return new Date(venture.updatedAt).getTime() > new Date(venture.siteApprovedAt).getTime();
}

const founderSet = (ids) => [...new Set(ids ?? [])].sort().join(" ");

// A name as a save would store it: the form trims it (toBody in VentureForm.jsx) and the API
// cleans it (cleanText), so a character either strips is no change.
const savedName = (value) => approvalNameKey(cleanText(String(value ?? "")));

/**
 * True when saving `after` would send an approved venture back to an admin: a member's change
 * to who founded it (the order doesn't count), to its name or its other founders in any way but
 * letter case and spacing (approvalNameKey) once cleaned as a save cleans them, or to its logo,
 * as the API judges it
 * (siteApprovalChange in portal-api/lib/store/records.js).
 */
export function needsApprovalAgain(before, after) {
  return (
    founderSet(before.founderIds) !== founderSet(after.founderIds) ||
    savedName(before.name) !== savedName(after.name) ||
    savedName(before.otherFounders) !== savedName(after.otherFounders) ||
    (before.logo ?? null) !== (after.logo ?? null)
  );
}
