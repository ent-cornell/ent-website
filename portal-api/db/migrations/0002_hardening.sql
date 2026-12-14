-- Invites remember the account that created them, so demoting or disabling that admin can
-- revoke the invites it left open. Invites made with the admin password have none.
alter table invites
  add column created_by_account_id text references accounts (id) on delete set null;
create index invites_created_by_account_id_idx on invites (created_by_account_id)
  where revoked_at is null;

-- Photos remember the account that uploaded them, for the daily upload cap per member.
alter table photos
  add column created_by_account_id text references accounts (id) on delete set null;
create index photos_created_by_account_id_idx on photos (created_by_account_id, created_at);

-- Retention: a rate-limit row is deleted once its window is long over, and sign-in audit
-- entries after 180 days (see lib/store/rate-limit.js and lib/store/audit.js).
create index rate_limits_window_start_idx on rate_limits (window_start);
create index audit_log_auth_at_idx on audit_log (at) where action like 'auth.%';
