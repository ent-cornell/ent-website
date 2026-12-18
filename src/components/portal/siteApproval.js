// Where a venture or a person stands on entcornell.com, from what the API sends
// (portal-api/README.md): a venture shows on the public Student Ventures page, and a person's
// card on the Brothers page, as soon as its founder or the member ticks "Show on entcornell.com"
// (showOnSite). An admin may check it afterwards (siteApproved, siteApprovedAt), which only tells
// the Admin page what is new there or changed since.
import { SITE_PERSON_STATUSES } from "../../../portal-api/lib/schema.js";

/** "shown" or "off", for a venture or a person. */
export const siteStatus = (record) => (record?.showOnSite ? "shown" : "off");

/** A person the Brothers page could list: not hidden, and a current member. */
export const canShowPerson = (person) =>
  !person.hidden && SITE_PERSON_STATUSES.includes(person.status);

/**
 * As siteStatus for a person's card, with "held" for a card the page leaves out because the
 * person is hidden or alumni (canShowPerson).
 */
export function personSiteStatus(person) {
  const status = siteStatus(person);
  return status === "shown" && !canShowPerson(person) ? "held" : status;
}

/** On entcornell.com, and no admin has checked it yet. */
export const isNewOnSite = (record) => siteStatus(record) === "shown" && !record.siteApprovedAt;

/** On entcornell.com, and changed since an admin last checked it. */
export function changedSinceCheck(record) {
  if (siteStatus(record) !== "shown" || !record.siteApprovedAt || !record.updatedAt) return false;
  return new Date(record.updatedAt).getTime() > new Date(record.siteApprovedAt).getTime();
}

const toLookAt = (record) => isNewOnSite(record) || changedSinceCheck(record);

/**
 * How many ventures and brothers' cards on entcornell.com an admin has yet to look at: new there,
 * or changed since an admin checked them.
 */
export const toLookAtCount = (data) =>
  data.ventures.filter(toLookAt).length +
  data.people.filter((person) => canShowPerson(person) && toLookAt(person)).length;
