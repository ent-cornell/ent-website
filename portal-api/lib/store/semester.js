// The semester update on Postgres (rules in lib/semester.js): one transaction a day. The row
// settings.semester_last_run holds the last day the rules ran; locking it and then updating it
// only while it still holds the day just read decides which of several instances runs, so a
// day's dates apply once. Moves change status alone (with the author and, for alumni, an
// admin's check of the card on entcornell.com), so a person an admin changed since keeps that
// change.
import {
  CURRENT_STATUSES,
  SEMESTER_ACTOR,
  SEMESTER_SETTING,
  isDay,
  planSemester,
  semesterAuditEntry,
} from "../semester.js";

const AUTHOR = `updated_by = '${SEMESTER_ACTOR}', updated_by_person_id = null,
  updated_by_account_id = null`;

// Alumni leave the Brothers page, and an admin's check of their card goes too, so a card an
// admin moves back to a listed status shows again and comes back to the Admin page as new.
const TO_ALUMNI = `update people set status = 'alumni', ${AUTHOR},
    site_approved_at = null, site_approved_by = null, site_approved_by_account_id = null
  where id = any($1::text[]) and deleted_at is null and status = any($2::text[])
  returning id`;

const TO_ACTIVE = `update people set status = 'active', ${AUTHOR}
  where id = any($1::text[]) and deleted_at is null and status = 'new_member'
  returning id`;

const sortedIds = (rows) => rows.map((row) => row.id).sort();

export function semesterMethods(ctx) {
  // today: "YYYY-MM-DD" in America/New_York. Returns { ran, first, alumniIds, activeIds,
  // dates }; ran is false when another run already covered today, and busy is true when
  // another instance is running it at that moment.
  async function semesterUpdate(today) {
    if (!isDay(today)) throw new Error("today is a YYYY-MM-DD day");
    return ctx.transaction(async (db) => {
      const idle = { ran: false, first: false, alumniIds: [], activeIds: [], dates: [] };
      // A run that waits on locks (a long admin import) gives up and is retried later, rather
      // than holding up the requests waiting for it.
      await db.query("set local lock_timeout = '2s'");
      await db.query("set local statement_timeout = '10s'");
      // Another instance holding the row is running the day already: skip it without waiting.
      const { rows } = await db.query(
        "select value #>> '{}' as day from settings where key = $1 for update skip locked",
        [SEMESTER_SETTING],
      );
      if (rows.length === 0) {
        const held = await db.query("select 1 from settings where key = $1", [SEMESTER_SETTING]);
        if (held.rows.length > 0) return { ...idle, busy: true };
        const inserted = await db.query(
          `insert into settings (key, value, updated_by) values ($1, to_jsonb($2::text), $3)
           on conflict (key) do nothing`,
          [SEMESTER_SETTING, today, SEMESTER_ACTOR],
        );
        return inserted.rowCount === 1 ? { ...idle, ran: true, first: true } : idle;
      }
      const lastRun = rows[0].day;
      if (isDay(lastRun) && lastRun >= today) return idle;
      const claimed = await db.query(
        `update settings set value = to_jsonb($2::text), updated_at = now(), updated_by = $3
         where key = $1 and value #>> '{}' is not distinct from $4`,
        [SEMESTER_SETTING, today, SEMESTER_ACTOR, lastRun],
      );
      if (claimed.rowCount !== 1) return idle;

      const [people, classes] = await Promise.all([
        db.query(
          `select id, status, grad_year as "gradYear", pledge_class as "pledgeClass"
           from people where deleted_at is null order by id`,
        ),
        db.query("select name, semester from pledge_classes where deleted_at is null"),
      ]);
      const plan = planSemester({
        people: people.rows,
        classes: classes.rows,
        lastRun: isDay(lastRun) ? lastRun : null,
        today,
      });
      if (plan.first) return { ...idle, ran: true, first: true };
      const active = await db.query(TO_ACTIVE, [plan.activeIds]);
      const alumni = await db.query(TO_ALUMNI, [plan.alumniIds, CURRENT_STATUSES]);
      const result = {
        ran: true,
        first: false,
        alumniIds: sortedIds(alumni.rows),
        activeIds: sortedIds(active.rows),
        dates: plan.dates,
      };
      if (result.alumniIds.length + result.activeIds.length > 0) {
        const entry = semesterAuditEntry(result);
        await db.query(
          `insert into audit_log (actor, action, collection, details)
           values ($1, $2, $3, $4::jsonb)`,
          [entry.actor, entry.action, entry.collection, JSON.stringify(entry.details)],
        );
      }
      return result;
    });
  }

  return { semesterUpdate };
}
