// Where a venture stands on entcornell.com, from what the API sends (portal-api/README.md,
// Ventures): it shows on the public Student Ventures page once a founder ticks "Show on
// entcornell.com" (showOnSite) and an admin approves it (siteApproved, siteApprovedAt).
import { approvalNameKey } from "../../../portal-api/lib/schema.js";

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

/**
 * True when saving `after` would send an approved venture back to an admin: a member's change
 * to who founded it (the order doesn't count), to its name or its other founders in any way but
 * letter case and spacing (approvalNameKey), or to its logo, as the API judges it
 * (siteApprovalChange in portal-api/lib/store/records.js).
 */
export function needsApprovalAgain(before, after) {
  return (
    founderSet(before.founderIds) !== founderSet(after.founderIds) ||
    approvalNameKey(before.name) !== approvalNameKey(after.name) ||
    approvalNameKey(before.otherFounders) !== approvalNameKey(after.otherFounders) ||
    (before.logo ?? null) !== (after.logo ?? null)
  );
}
