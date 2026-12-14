// People-specific queries: matching a sign-in to the roster, profile review and lineage.
import { readMany, readOne, recordNotFound } from "./records.js";
import { DEFS } from "./tables.js";

const people = DEFS.people;

// The lineage forest over live people. Someone whose big is missing or deleted starts a
// tree of their own, so depth 0 always means "no big on the map". Loops cannot exist (the
// check_lineage trigger refuses them), so the recursion always ends.
const LINEAGE_SQL = `
  with recursive live as (
    select id, big_id from people where deleted_at is null
  ),
  tree (id, big_id, depth, root_id) as (
    select l.id, null::text, 0, l.id
    from live l
    where l.big_id is null or not exists (select 1 from live b where b.id = l.big_id)
    union all
    select l.id, l.big_id, t.depth + 1, t.root_id
    from live l
    join tree t on l.big_id = t.id
  )
  select id, big_id as "bigId", depth, root_id as "rootId" from tree order by depth, id`;

function nonEmpty(value) {
  return typeof value === "string" && value.trim() !== "";
}

export function peopleMethods(ctx) {
  // Email first: it is the more specific match. Hidden people still match (hidden is about
  // the directory, not about signing in); deleted people never do, and neither does an email or
  // NetID still listed in enrichedFields: one filled in from public sources is a guess, and a
  // guess must not sign anyone in. The column names are the field names.
  async function findForSignIn({ email, netid } = {}) {
    const attempts = [
      ["email", email],
      ["netid", netid],
    ].filter(([, value]) => nonEmpty(value));
    for (const [column, value] of attempts) {
      const [person] = await readMany(
        ctx,
        people,
        `t.deleted_at is null and t.${column} is not null and lower(t.${column}) = lower($1) ` +
          "and not ($2 = any (t.enriched_fields))",
        [value.trim(), column],
      );
      if (person) return { person, matchedOn: column };
    }
    return null;
  }

  // The member confirmed their profile: nothing on it is unconfirmed enrichment any more.
  async function setReviewed(personId, { actor, actorPersonId, actorAccountId } = {}) {
    return ctx.transaction(async (db) => {
      const { rowCount } = await db.query(
        "update people set reviewed_at = now(), enriched_fields = '{}', updated_by = $2, " +
          "updated_by_person_id = $3, updated_by_account_id = $4 " +
          "where id = $1 and deleted_at is null",
        [personId, actor ?? null, actorPersonId ?? null, actorAccountId ?? null],
      );
      if (rowCount === 0) throw recordNotFound("people", personId);
      return readOne(db, people, personId);
    });
  }

  async function lineage() {
    const { rows } = await ctx.query(LINEAGE_SQL);
    return rows;
  }

  // Every live person's id and hidden flag, oldest first: enough to tell whom a viewer may
  // see (viewFor in lib/serialize.js) without reading whole records.
  async function visibility() {
    const { rows } = await ctx.query(
      "select id, hidden from people where deleted_at is null order by created_at, id",
    );
    return rows;
  }

  return { findForSignIn, setReviewed, lineage, visibility };
}
