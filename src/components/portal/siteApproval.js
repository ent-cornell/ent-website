// Where a venture or a person stands on entcornell.com, from what the API sends
// (portal-api/README.md): a venture shows on the public Student Ventures page, and a person's
// card on the Brothers page, once its founder or the member ticks "Show on entcornell.com"
// (showOnSite) and an admin approves it (siteApproved, siteApprovedAt).
import {
  SITE_PERSON_STATUSES,
  approvalNameKey,
  cleanText,
} from "../../../portal-api/lib/schema.js";

/** "shown", "waiting" (ticked, no approval yet) or "off", for a venture or a person. */
export function siteStatus(venture) {
  if (!venture?.showOnSite) return "off";
  return venture.siteApproved ? "shown" : "waiting";
}

export const isWaiting = (venture) => siteStatus(venture) === "waiting";

/** A person the Brothers page could list: not hidden, and a current member. */
export const canShowPerson = (person) =>
  !person.hidden && SITE_PERSON_STATUSES.includes(person.status);

/**
 * As siteStatus for a person's card, with "held" for an approved card the page leaves out
 * because the person is hidden or alumni (canShowPerson).
 */
export function personSiteStatus(person) {
  const status = siteStatus(person);
  return status === "shown" && !canShowPerson(person) ? "held" : status;
}

/** How many ventures and people wait for an admin before they show on entcornell.com. */
export const waitingCount = (data) =>
  data.ventures.filter(isWaiting).length +
  data.people.filter((person) => canShowPerson(person) && isWaiting(person)).length;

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
