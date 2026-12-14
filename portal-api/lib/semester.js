// The semester update: member statuses that change on their own as semesters end. Both stores
// run it (people.semesterUpdate) on the first API request of each day, and this file holds the
// rules they share, with no database and no clock of its own.
//
// 1. End of the new member semester: when a pledge class's semester ends, its new members
//    become active brothers. Fall YYYY ends on January 1 of YYYY+1, Spring YYYY on June 1 of
//    YYYY and Summer YYYY on September 1 of YYYY. A class with no semester, or one that does
//    not read as one of those, is skipped.
// 2. Graduation: on June 1 of a person's gradYear, a current member (new member, active or
//    away) becomes alumni. People with no gradYear never change. It applies after rule 1.
//
// Dates are days in America/New_York. Each date applies once: a run applies the dates after the
// last day the rules ran, up to and including today. The first run only records today.

export const SEMESTER_ACTOR = "semester update";
const SEMESTER_AUDIT_ACTION = "people.semester";
export const SEMESTER_SETTING = "semester_last_run";
export const CURRENT_STATUSES = ["new_member", "active", "away"];
const ZONE = "America/New_York";

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const dayFormat = new Intl.DateTimeFormat("en-CA", {
  timeZone: ZONE,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

// The day `date` falls on in Ithaca, as "YYYY-MM-DD".
export function dayInNewYork(date) {
  return dayFormat.format(date);
}

export const isDay = (value) => typeof value === "string" && DAY.test(value);

const SEASON_END = {
  fall: (year) => `${year + 1}-01-01`,
  spring: (year) => `${year}-06-01`,
  summer: (year) => `${year}-09-01`,
};

// "Fall 2026" ends "2027-01-01"; anything else that is not a season and a year is null.
export function semesterEnd(semester) {
  const match = /^\s*(fall|spring|summer)\s+(\d{4})\s*$/i.exec(String(semester ?? ""));
  if (!match) return null;
  return SEASON_END[match[1].toLowerCase()](Number(match[2]));
}

const graduationDay = (year) => `${year}-06-01`;

// Class names match in any case and with any spacing: " Alpha  Beta " is "alpha beta".
export const classKey = (name) =>
  String(name ?? "")
    .trim()
    .replace(/\s+/g, " ")
    .toLowerCase();

// The semester a class added on `day` should get: the next one it can still finish. January to
// May is that year's Spring; June to November that year's Fall; December next year's Spring.
// Never Summer, and never a semester that has already ended, whose new members would not move
// on their own.
export function semesterForNewClass(day) {
  const match = /^(\d{4})-(\d{2})/.exec(String(day ?? ""));
  if (!match) return "";
  const year = Number(match[1]);
  const month = Number(match[2]);
  if (month <= 5) return `Spring ${year}`;
  if (month <= 11) return `Fall ${year}`;
  return `Spring ${year + 1}`;
}

const inWindow = (day, after, through) => day > after && day <= through;

// What a run on `today` changes, given the last day the rules ran (null on the very first run).
// people: live people { id, status, gradYear, pledgeClass }; classes: live { name, semester }.
// Returns { first, alumniIds, activeIds, dates }: who becomes alumni, who becomes active, and
// the rule dates the run covers, oldest first.
export function planSemester({ people, classes, lastRun, today }) {
  const none = { alumniIds: [], activeIds: [], dates: [] };
  if (!isDay(lastRun)) return { first: true, ...none };
  if (!(today > lastRun)) return { first: false, ...none };

  const dates = new Set();
  const endedClasses = new Set();
  for (const pledgeClass of classes) {
    const end = semesterEnd(pledgeClass.semester);
    if (!end || !inWindow(end, lastRun, today)) continue;
    endedClasses.add(classKey(pledgeClass.name));
    dates.add(end);
  }
  const graduating = new Set();
  const firstYear = Number(lastRun.slice(0, 4));
  for (let year = firstYear; year <= Number(today.slice(0, 4)); year += 1) {
    if (!inWindow(graduationDay(year), lastRun, today)) continue;
    graduating.add(year);
    dates.add(graduationDay(year));
  }

  const alumniIds = [];
  const activeIds = [];
  for (const person of people) {
    let status = person.status;
    if (status === "new_member" && endedClasses.has(classKey(person.pledgeClass))) {
      status = "active";
    }
    if (CURRENT_STATUSES.includes(status) && graduating.has(person.gradYear)) status = "alumni";
    if (status === person.status) continue;
    (status === "alumni" ? alumniIds : activeIds).push(person.id);
  }
  return { first: false, alumniIds, activeIds, dates: [...dates].sort() };
}

// The audit entry of a run that changed someone.
export function semesterAuditEntry({ alumniIds, activeIds, dates }) {
  return {
    actor: SEMESTER_ACTOR,
    action: SEMESTER_AUDIT_ACTION,
    collection: "people",
    details: { alumni: alumniIds, active: activeIds, dates },
  };
}
