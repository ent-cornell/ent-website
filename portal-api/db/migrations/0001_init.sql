-- The portal's data model. Column names are the snake_case of the field names in
-- lib/schema.js. Enum values (status, categories, stages, types, warmth, openTo) are
-- validated by the API from schema.js, so the database has no CHECKs for them and members
-- can extend an enum by editing schema.js alone.
--
-- scripts/migrate.mjs runs this file in one transaction; it must not contain BEGIN or
-- COMMIT.

-- Every record table: updated_at and version move on each UPDATE, which is what the API's
-- optimistic concurrency (If-Match) compares.
create function touch_record() returns trigger
language plpgsql as $$
begin
  new.updated_at := now();
  new.version := old.version + 1;
  return new;
end
$$;

-- People -----------------------------------------------------------------------------

create table people (
  id text primary key check (id ~ '^p_[a-z0-9]{10}$'),
  name text,
  status text,
  pledge_class text,
  grad_year integer,
  email text,
  netid text,
  majors text,
  minors text,
  college text,
  hometown text,
  location text,
  headline text,
  current_title text,
  current_company text,
  industries text[] not null default '{}',
  skills text[] not null default '{}',
  interests text[] not null default '{}',
  experience jsonb not null default '[]',
  positions jsonb not null default '[]',
  linkedin text,
  website text,
  bio text,
  ask_me_about text,
  looking_for text,
  open_to text[] not null default '{}',
  involvement text,
  hobbies text,
  big_id text references people (id) on delete set null,
  family text,
  photo text,
  hidden boolean not null default false,
  sources jsonb not null default '[]',
  -- When the member last confirmed their own profile.
  reviewed_at timestamptz,
  -- Fields filled from public sources that the member has not confirmed yet.
  enriched_fields text[] not null default '{}',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by text,
  updated_by text,
  deleted_at timestamptz,
  version integer not null default 1
);

-- Sign-in matches a Google account to the roster by email or netid, so each may belong to
-- one live person only. Deleted people release theirs.
create unique index people_email_key on people (lower(email))
  where email is not null and deleted_at is null;
create unique index people_netid_key on people (lower(netid))
  where netid is not null and deleted_at is null;
create index people_big_id_idx on people (big_id);

create trigger people_touch before update on people
  for each row execute function touch_record();

-- The lineage map is a tree: a big may not be the person, nor any of their littles. The
-- walk covers deleted people too, so restoring someone can never close a loop.
create function check_lineage() returns trigger
language plpgsql as $$
begin
  if new.big_id is null then
    return new;
  end if;
  if new.big_id = new.id then
    raise exception using errcode = 'check_violation', message = 'lineage_cycle';
  end if;
  -- Two concurrent edits could each close half of a loop; take turns.
  perform pg_advisory_xact_lock(hashtext('ent_portal.lineage'));
  if exists (
    with recursive ancestors (id) as (
      select p.big_id from people p where p.id = new.big_id
      union
      select p.big_id from people p join ancestors a on p.id = a.id
    )
    select 1 from ancestors where ancestors.id = new.id
  ) then
    raise exception using errcode = 'check_violation', message = 'lineage_cycle';
  end if;
  return new;
end
$$;

create trigger people_lineage before insert or update of big_id on people
  for each row execute function check_lineage();

-- Ventures ---------------------------------------------------------------------------

create table ventures (
  id text primary key check (id ~ '^v_[a-z0-9]{10}$'),
  name text,
  tagline text,
  description text,
  category text,
  stage text,
  founded_year integer,
  location text,
  other_founders text,
  website text,
  instagram text,
  linkedin text,
  deck_url text,
  programs text[] not null default '{}',
  awards text[] not null default '{}',
  funding text,
  hiring boolean not null default false,
  looking_for text,
  logo text,
  sources jsonb not null default '[]',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by text,
  updated_by text,
  deleted_at timestamptz,
  version integer not null default 1
);

create trigger ventures_touch before update on ventures
  for each row execute function touch_record();

-- ventures.founderIds, in the order the record lists them.
create table venture_founders (
  venture_id text not null references ventures (id) on delete cascade,
  person_id text not null references people (id) on delete cascade,
  position integer not null,
  primary key (venture_id, person_id)
);
create index venture_founders_person_id_idx on venture_founders (person_id);

-- Contacts ---------------------------------------------------------------------------

create table contacts (
  id text primary key check (id ~ '^c_[a-z0-9]{10}$'),
  name text,
  title text,
  organization text,
  category text,
  email text,
  linkedin text,
  website text,
  location text,
  tags text[] not null default '{}',
  can_help_with text,
  notes text,
  warmth text,
  do_not_contact boolean not null default false,
  sources jsonb not null default '[]',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by text,
  updated_by text,
  deleted_at timestamptz,
  version integer not null default 1
);

create trigger contacts_touch before update on contacts
  for each row execute function touch_record();

-- contacts.ownerIds (the brothers who are the point of contact).
create table contact_owners (
  contact_id text not null references contacts (id) on delete cascade,
  person_id text not null references people (id) on delete cascade,
  position integer not null,
  primary key (contact_id, person_id)
);
create index contact_owners_person_id_idx on contact_owners (person_id);

-- Interactions -----------------------------------------------------------------------

create table interactions (
  id text primary key check (id ~ '^i_[a-z0-9]{10}$'),
  date text,
  type text,
  title text,
  organization text,
  summary text,
  outcome text,
  links text[] not null default '{}',
  sources jsonb not null default '[]',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by text,
  updated_by text,
  deleted_at timestamptz,
  version integer not null default 1
);

create trigger interactions_touch before update on interactions
  for each row execute function touch_record();

-- interactions.contactIds
create table interaction_contacts (
  interaction_id text not null references interactions (id) on delete cascade,
  contact_id text not null references contacts (id) on delete cascade,
  position integer not null,
  primary key (interaction_id, contact_id)
);
create index interaction_contacts_contact_id_idx on interaction_contacts (contact_id);

-- interactions.personIds
create table interaction_people (
  interaction_id text not null references interactions (id) on delete cascade,
  person_id text not null references people (id) on delete cascade,
  position integer not null,
  primary key (interaction_id, person_id)
);
create index interaction_people_person_id_idx on interaction_people (person_id);

-- Competitions -----------------------------------------------------------------------

create table competitions (
  id text primary key check (id ~ '^pc_[a-z0-9]{10}$'),
  name text,
  date text,
  semester text,
  pledge_class text,
  location text,
  format text,
  judge_names text,
  -- [{ place, ventureId, ventureName, personIds, teamNames, prize }]; the store checks the
  -- ids on write, since jsonb cannot carry foreign keys.
  placements jsonb not null default '[]',
  notes text,
  links text[] not null default '{}',
  sources jsonb not null default '[]',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by text,
  updated_by text,
  deleted_at timestamptz,
  version integer not null default 1
);

create trigger competitions_touch before update on competitions
  for each row execute function touch_record();

-- competitions.judgeIds
create table competition_judges (
  competition_id text not null references competitions (id) on delete cascade,
  contact_id text not null references contacts (id) on delete cascade,
  position integer not null,
  primary key (competition_id, contact_id)
);
create index competition_judges_contact_id_idx on competition_judges (contact_id);

-- Resources --------------------------------------------------------------------------

create table resources (
  id text primary key check (id ~ '^r_[a-z0-9]{10}$'),
  title text,
  url text,
  category text,
  description text,
  tags text[] not null default '{}',
  pinned boolean not null default false,
  sources jsonb not null default '[]',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by text,
  updated_by text,
  deleted_at timestamptz,
  version integer not null default 1
);

create trigger resources_touch before update on resources
  for each row execute function touch_record();

-- Pledge classes (the "classes" collection) --------------------------------------------

create table pledge_classes (
  id text primary key check (id ~ '^k_[a-z0-9]{10}$'),
  name text,
  semester text,
  -- The schema's `order` field; ORDER is a reserved word.
  sort_order integer,
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by text,
  updated_by text,
  deleted_at timestamptz,
  version integer not null default 1
);

-- "Xi" and "xi" are the same class.
create unique index pledge_classes_name_key on pledge_classes (lower(name))
  where deleted_at is null;

create trigger pledge_classes_touch before update on pledge_classes
  for each row execute function touch_record();

-- Accounts (Google sign-ins) -----------------------------------------------------------

create table accounts (
  id text primary key check (id ~ '^a_[a-z0-9]{10}$'),
  google_sub text not null unique,
  email text not null,
  email_verified boolean not null,
  name text,
  picture_url text,
  -- One account per person; "claimed" means an active account links here.
  person_id text unique references people (id) on delete set null,
  role text not null check (role in ('member', 'admin')),
  status text not null check (status in ('pending', 'active', 'disabled')),
  verified_via text check (verified_via in ('roster_email', 'roster_netid', 'invite', 'admin')),
  request_note text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  last_login_at timestamptz,
  version integer not null default 1
);

-- A sign-in only stamps last_login_at; it is not an edit, so it must not bump the version
-- an admin's pending change was based on.
create function touch_account() returns trigger
language plpgsql as $$
begin
  if (to_jsonb(new) - 'last_login_at') is distinct from (to_jsonb(old) - 'last_login_at') then
    new.updated_at := now();
    new.version := old.version + 1;
  end if;
  return new;
end
$$;

create trigger accounts_touch before update on accounts
  for each row execute function touch_account();

-- Invites ----------------------------------------------------------------------------

create table invites (
  id text primary key check (id ~ '^inv_[a-z0-9]{10}$'),
  -- sha256 hex of the raw token; the token itself is shown once and never stored.
  token_hash text not null unique,
  label text not null,
  pledge_class text,
  person_id text references people (id) on delete set null,
  role text not null default 'member' check (role in ('member', 'admin')),
  max_uses integer not null check (max_uses between 1 and 500),
  uses integer not null default 0 check (uses >= 0),
  expires_at timestamptz not null,
  created_by text,
  created_at timestamptz not null default now(),
  revoked_at timestamptz
);

-- Settings ---------------------------------------------------------------------------

-- Keys: announcement, password_hash, admin_password_hash, session_epoch.
create table settings (
  key text primary key,
  value jsonb not null,
  updated_at timestamptz not null default now(),
  updated_by text
);

-- Audit log --------------------------------------------------------------------------

-- details.changed lists field names only, never values.
create table audit_log (
  id bigserial primary key,
  at timestamptz not null default now(),
  actor text,
  account_id text,
  role text,
  action text not null,
  collection text,
  record_id text,
  ip_hash text,
  details jsonb
);
create index audit_log_at_idx on audit_log (at desc);

-- Photos -----------------------------------------------------------------------------

create table photos (
  id text primary key check (id ~ '^[A-Za-z0-9_-]{22}$'),
  content_type text not null check (content_type in ('image/webp', 'image/jpeg', 'image/png')),
  bytes bytea not null,
  size integer not null check (size between 1 and 1500000),
  created_at timestamptz not null default now(),
  created_by text
);

-- Rate limits ------------------------------------------------------------------------

-- One fixed window per key (for example a hashed IP); see store.rateLimit.hit.
create table rate_limits (
  key text primary key,
  window_start timestamptz not null,
  count integer not null check (count >= 0)
);
