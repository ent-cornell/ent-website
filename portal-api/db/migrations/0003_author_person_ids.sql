-- Who wrote a record, as a person. created_by and updated_by keep the name; these columns keep
-- the person the member who wrote is linked to, and stay null for the two shared passwords,
-- imports and rows written before this migration. The API shows the name only to admins and
-- to those who can see that person, so a hidden member's name stays out of what the others
-- read, whenever they wrote, and comes back if they are shown again.
--
-- No foreign key: an export carries created_by_person_id, and an import may restore a record
-- without (or before) the person it names. An id that names nobody shows as "A member".
alter table people
  add column created_by_person_id text check (created_by_person_id ~ '^p_[a-z0-9]{10}$'),
  add column updated_by_person_id text check (updated_by_person_id ~ '^p_[a-z0-9]{10}$');

alter table ventures
  add column created_by_person_id text check (created_by_person_id ~ '^p_[a-z0-9]{10}$'),
  add column updated_by_person_id text check (updated_by_person_id ~ '^p_[a-z0-9]{10}$');

alter table contacts
  add column created_by_person_id text check (created_by_person_id ~ '^p_[a-z0-9]{10}$'),
  add column updated_by_person_id text check (updated_by_person_id ~ '^p_[a-z0-9]{10}$');

alter table interactions
  add column created_by_person_id text check (created_by_person_id ~ '^p_[a-z0-9]{10}$'),
  add column updated_by_person_id text check (updated_by_person_id ~ '^p_[a-z0-9]{10}$');

alter table competitions
  add column created_by_person_id text check (created_by_person_id ~ '^p_[a-z0-9]{10}$'),
  add column updated_by_person_id text check (updated_by_person_id ~ '^p_[a-z0-9]{10}$');

alter table resources
  add column created_by_person_id text check (created_by_person_id ~ '^p_[a-z0-9]{10}$'),
  add column updated_by_person_id text check (updated_by_person_id ~ '^p_[a-z0-9]{10}$');

alter table pledge_classes
  add column created_by_person_id text check (created_by_person_id ~ '^p_[a-z0-9]{10}$'),
  add column updated_by_person_id text check (updated_by_person_id ~ '^p_[a-z0-9]{10}$');
