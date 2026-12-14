-- The pledge class of the invite an account came in with, copied when the link or code is
-- redeemed. A new member's profile starts in this class, so it is kept on the account and not
-- only in the session that redeemed the invite: signing in again before making a profile no
-- longer loses it. Null for accounts that came in any other way.
alter table accounts
  add column invite_pledge_class text check (char_length(invite_pledge_class) <= 40);
