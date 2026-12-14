-- Venture name keys fold compatibility forms too (NFKD instead of 0007's NFD), the same as
-- ventureNameKey in lib/schema.js: full-width letters, mathematical letters, ligatures, Roman
-- numerals and circled letters become the plain letters they stand for, so "Ｆｒａｎ Labs",
-- "𝐅𝐫𝐚𝐧 Labs" and "Fran Labs" are one name, and "Proﬁt Co" is "Profit Co". Letters of other
-- scripts that look like Latin ones (Cyrillic "а", Greek "ο") are still different letters, and
-- are dropped from the key like any other.
--
-- It stops without changing anything, leaving the database at 0007, when:
--   * a live venture's name has no letter a to z or digit once folded (for example a name only
--     in another script, or only emoji). The API refuses such a name, so an export of it could
--     not be imported again and the portal could not save that venture. Rename it, then rerun.
--   * two live ventures share the new key ("could not create unique index"). Rename one, rerun.
-- The README's deploy notes have a query that lists both before a deploy.
--
-- Dropping and adding the column fires no row trigger, so versions and updatedAt stay as they
-- were. normalize() is immutable and needs a UTF8 database, which every hosted Postgres is.
do $$
begin
  if exists (
    select 1 from ventures
    where deleted_at is null
      and name is not null
      and regexp_replace(normalize(name, NFKD), '[^A-Za-z0-9]', '', 'g') = ''
  ) then
    raise exception 'A live venture''s name has no letter (a to z) or digit. Rename it in the portal, then run the migrations again.';
  end if;
end
$$;

drop index ventures_name_key;

alter table ventures drop column name_key;

alter table ventures
  add column name_key text generated always as (
    nullif(lower(regexp_replace(normalize(name, NFKD), '[^A-Za-z0-9]', '', 'g')), '')
  ) stored;

create unique index ventures_name_key on ventures (name_key) where deleted_at is null;
