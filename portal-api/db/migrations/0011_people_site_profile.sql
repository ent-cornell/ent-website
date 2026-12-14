-- A member's card on entcornell.com/brothers. The public feed (GET /public/people) lists only
-- live people with show_on_site and an approval, the way migration 0009 does for ventures, so
-- no one shows on the club's public site without choosing to and an admin looking first.
--
--   show_on_site                  the member's choice to show their card
--   show_email_on_site            the card shows their email and a mail button
--   photo_focus                   where the card's crop sits on the photo, 0 (top) to 100
--                                 (bottom); null for the page's default
--   site_role                     the e-board role the card shows, such as President; set by
--                                 admins only
--   site_role_order               where that card comes in the e-board, lowest first
--   site_approved_at, site_approved_by, site_approved_by_account_id
--                                 as for ventures (0009): when and by whom an admin approved
--                                 the card; cleared when a member's change sends it back
--
-- Nobody is shown yet: every person starts off the site. The static Brothers page's people
-- come in through npm run db:brothers-page, never through this file.
alter table people
  add column show_on_site boolean not null default false,
  add column show_email_on_site boolean not null default false,
  add column photo_focus integer check (photo_focus between 0 and 100),
  add column site_role text,
  add column site_role_order integer check (site_role_order between 0 and 999),
  add column site_approved_at timestamptz,
  add column site_approved_by text,
  add column site_approved_by_account_id text references accounts (id) on delete set null;
