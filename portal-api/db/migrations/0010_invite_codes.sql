-- Invite codes: every member invite made from now on also gets a short code that a pending
-- Google account can type to get in (POST /auth/code), instead of waiting for an admin.
--
--   code_hash   HMAC-SHA256 hex of the code, keyed with the session secret; the code itself is
--               shown once and never stored. Null for admin invites, which have no code, and
--               for invites made before this migration, whose links keep working.
alter table invites
  add column code_hash text unique check (code_hash ~ '^[0-9a-f]{64}$'),
  add constraint invites_code_member_only check (code_hash is null or role = 'member');
