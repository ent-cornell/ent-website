-- Who wrote a record, as an account. 0003 keeps the person the writer was linked to, which a
-- member without a profile yet, or whose profile was deleted, doesn't have, and which rows from
-- before 0003 lack. These columns keep the account that wrote. When a row names no person, the
-- API takes its author's person from the account (lib/store/records.js), so a member others
-- can't see stays unnamed on what they wrote before they had a profile, after it was deleted
-- and before 0003.
alter table people
  add column created_by_account_id text references accounts (id) on delete set null,
  add column updated_by_account_id text references accounts (id) on delete set null;

alter table ventures
  add column created_by_account_id text references accounts (id) on delete set null,
  add column updated_by_account_id text references accounts (id) on delete set null;

alter table contacts
  add column created_by_account_id text references accounts (id) on delete set null,
  add column updated_by_account_id text references accounts (id) on delete set null;

alter table interactions
  add column created_by_account_id text references accounts (id) on delete set null,
  add column updated_by_account_id text references accounts (id) on delete set null;

alter table competitions
  add column created_by_account_id text references accounts (id) on delete set null,
  add column updated_by_account_id text references accounts (id) on delete set null;

alter table resources
  add column created_by_account_id text references accounts (id) on delete set null,
  add column updated_by_account_id text references accounts (id) on delete set null;

alter table pledge_classes
  add column created_by_account_id text references accounts (id) on delete set null,
  add column updated_by_account_id text references accounts (id) on delete set null;

-- The rows written so far. The audit log names the account behind every change a signed-in
-- member made. In order, for created_by and updated_by alike:
--   1. the entry that created the record (for created_by) or its latest change (for
--      updated_by), when that entry's name is the row's: an import or the admin password may
--      have written since, and they log no account for the record;
--   2. else the one account that ever wrote under the row's name;
--   3. else the one person who has that name, deleted or not (an import's createdBy, say).
-- A name that matches none of these, such as "Admin" or "db:seed", stays as it is. Filling in
-- who wrote a row is no edit of it, so <table>_touch is off meanwhile: versions and updatedAt
-- stay as they were.
do $$
declare
  target record;
  author text;
  actions text;
  newest text;
begin
  for target in
    select * from (values
      ('people', 'people'),
      ('ventures', 'ventures'),
      ('contacts', 'contacts'),
      ('interactions', 'interactions'),
      ('competitions', 'competitions'),
      ('resources', 'resources'),
      ('pledge_classes', 'classes')
    ) as list (table_name, collection)
  loop
    execute format('alter table %I disable trigger %I', target.table_name,
      target.table_name || '_touch');
    foreach author in array array['created', 'updated'] loop
      if author = 'created' then
        actions := $a$('record.create', 'profile.create')$a$;
        newest := 'at, id';
      else
        actions := $a$('record.create', 'record.update', 'record.delete', 'record.restore',
          'profile.create', 'profile.review')$a$;
        newest := 'at desc, id desc';
      end if;

      execute format(
        $sql$
        update %1$I r set %2$I = e.account_id
        from (
          select distinct on (record_id) record_id, account_id, actor
          from audit_log
          where collection = %3$L and action in %4$s
          order by record_id, %5$s
        ) e
        where e.record_id = r.id and e.actor = r.%6$I
          and exists (select 1 from accounts a where a.id = e.account_id)
        $sql$,
        target.table_name, author || '_by_account_id', target.collection, actions, newest,
        author || '_by');

      execute format(
        $sql$
        update %1$I r set %2$I = n.account_id
        from (
          select actor, min(account_id) as account_id
          from audit_log
          where actor is not null and account_id is not null
          group by actor
          having count(distinct account_id) = 1
        ) n
        where r.%2$I is null and r.%3$I is null and n.actor = r.%4$I
          and exists (select 1 from accounts a where a.id = n.account_id)
        $sql$,
        target.table_name, author || '_by_account_id', author || '_by_person_id',
        author || '_by');

      execute format(
        $sql$
        update %1$I r set %3$I = p.id
        from (select name, min(id) as id from people group by name having count(*) = 1) p
        where r.%2$I is null and r.%3$I is null and p.name = r.%4$I
        $sql$,
        target.table_name, author || '_by_account_id', author || '_by_person_id',
        author || '_by');
    end loop;
    execute format('alter table %I enable trigger %I', target.table_name,
      target.table_name || '_touch');
  end loop;
end
$$;
