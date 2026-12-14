-- Two more admin choices for a member's card on entcornell.com/brothers, so the page from the
-- portal's feed can read like the static page did:
--
--   site_note    a short line the card shows above the name, such as "Currently Away" or
--                "Director of Alumni Relations"; set by admins only
--   site_order   where the card comes in its pledge class, lowest first; cards without one
--                come after, by name
--
-- npm run db:brothers-page brings both in from the static page (an entry's `extra` and its
-- place in its class).
alter table people
  add column site_note text,
  add column site_order integer check (site_order between 0 and 999);
