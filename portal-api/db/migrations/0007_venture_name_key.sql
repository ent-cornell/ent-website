-- Two live ventures may not share a name: the public Student Ventures page lists each venture
-- once. Names are compared by their key, the same as ventureNameKey in lib/schema.js: the name
-- decomposed (NFD), with everything but the letters a to z and the digits removed, in
-- lowercase, so "Café Labs", "cafe-labs" and "CAFE LABS!" are one name. A name with no letter
-- or digit has no key (null): the API refuses such a name, and the index ignores it.
--
-- The column is generated, so every write (the API, imports, db:seed, restores) keeps it in
-- step, and the partial unique index on live rows lets only one of two simultaneous writes of
-- the same name win; the API answers the other 409 conflict with { "name": "already listed" }.
-- Adding the column fires no row trigger, so versions and updatedAt stay as they were.
-- normalize() needs a UTF8 database, which every hosted Postgres is by default.
alter table ventures
  add column name_key text generated always as (
    nullif(lower(regexp_replace(normalize(name, NFD), '[^A-Za-z0-9]', '', 'g')), '')
  ) stored;

create unique index ventures_name_key on ventures (name_key) where deleted_at is null;
