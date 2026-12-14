-- An admin approves a venture before it first shows on entcornell.com. The public feed
-- (GET /public/ventures) lists only live ventures with show_on_site and an approval, so a member
-- can't put a venture on the club's public site, or take over one that is there, without an
-- admin looking at it first.
--
--   site_approved_at              when an admin approved it; null when no admin has, or when a
--                                 member's change to its founders or its name's key sent it back
--   site_approved_by              who approved, by name, the way created_by and updated_by name
--                                 a writer: a member's name, the admin password's, or an actor
--                                 such as "db:seed" or "migration 0009" for scripts
--   site_approved_by_account_id   the Google account that approved, as the *_by_account_id
--                                 columns of 0004 keep it; null for passwords and scripts
alter table ventures
  add column site_approved_at timestamptz,
  add column site_approved_by text,
  add column site_approved_by_account_id text references accounts (id) on delete set null;

-- The ventures on show today were picked by the site's owner, who curated the static list in
-- StudentVenturesData.js, so they stay on show: every live venture with show_on_site is
-- approved now by "migration 0009". Approving is no edit of the venture, so ventures_touch is
-- off meanwhile: versions and updatedAt stay as they were.
alter table ventures disable trigger ventures_touch;

update ventures
set site_approved_at = now(),
    site_approved_by = 'migration 0009'
where show_on_site and deleted_at is null;

alter table ventures enable trigger ventures_touch;
