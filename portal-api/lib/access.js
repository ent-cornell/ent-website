// Who may do what. Pure functions of the principal (lib/auth/principal.js) and the record, so
// the whole matrix can be tested without a request:
//   password          reads everything except hidden people and members-only fields; no writes
//   pending account   only its own session, /me and its approval request
//   active member     reads everything, creates anything, edits any record except other
//                     people and ventures founded by others; shows a venture on
//                     entcornell.com only as one of its founders; never deletes, restores or
//                     sets adminOnly fields
//   admin             everything (an admin account, or the admin password)
import { forbidden, pendingApproval, signInRequired, unauthenticated } from "./http/errors.js";

const isSignedIn = (principal) => principal.kind !== "none";

const isPending = (principal) => principal.kind === "account" && principal.status === "pending";

const isActiveAccount = (principal) =>
  principal.kind === "account" && principal.status === "active";

export function isAdmin(principal) {
  return principal.kind === "admin" || (isActiveAccount(principal) && principal.role === "admin");
}

function canRead(principal) {
  return principal.kind === "password" || principal.kind === "admin" || isActiveAccount(principal);
}

function canWrite(principal) {
  return principal.kind === "admin" || isActiveAccount(principal);
}

// True when the principal is the account linked to this person.
function ownsPerson(principal, personId) {
  return (
    principal.kind === "account" && Boolean(personId) && principal.account?.personId === personId
  );
}

// Hidden people are only for admins, and for the member the profile belongs to.
export function canSeeRecord(principal, collection, record) {
  if (collection !== "people" || !record.hidden) return true;
  return isAdmin(principal) || ownsPerson(principal, record.id);
}

export function canEditRecord(principal, collection, record) {
  if (!canWrite(principal)) return false;
  if (isAdmin(principal)) return true;
  return collection !== "people" || ownsPerson(principal, record.id);
}

// Ventures belong to their founders. For everyone but admins, a venture with founders the
// principal can see (seesPerson, from viewFor) changes only by one of them; a venture with none
// they can see (no founders, or only hidden or deleted ones, who count as absent) by any
// member, who may add founders to it, themselves included. GET responses carry the answer as
// each venture's canEdit, so the site shows its Edit button from the same rule.
export function canChangeVenture(principal, venture, seesPerson) {
  if (!canWrite(principal)) return false;
  if (isAdmin(principal)) return true;
  const founders = (venture.founderIds ?? []).filter((id) => seesPerson(id));
  return founders.length === 0 || founders.includes(principal.actorPersonId);
}

// After a write by anyone but an admin, a venture may be on show on entcornell.com only when
// the writer's own person is among its founders: no one can publish someone else's venture,
// and an account with no profile can't publish one. Taking it off show needs no more than
// canChangeVenture.
export function canShowVenture(principal, founderIds) {
  if (isAdmin(principal)) return true;
  return Boolean(principal.actorPersonId) && (founderIds ?? []).includes(principal.actorPersonId);
}

// Admins manage accounts, but an admin account can't demote or disable itself: the last admin
// locking themselves out would need the break-glass password to undo.
export function canChangeAccount(principal, target, changes) {
  if (!isAdmin(principal)) return false;
  const self = principal.kind === "account" && principal.account?.id === target.id;
  if (!self) return true;
  const demotes = changes.role !== undefined && changes.role !== "admin";
  const deactivates = changes.status !== undefined && changes.status !== "active";
  return !demotes && !deactivates;
}

// The error for a principal that lacks a permission. The brother password always gets
// sign_in_required: signing in is what unlocks more.
function denial(principal) {
  if (!isSignedIn(principal)) return unauthenticated();
  if (isPending(principal)) return pendingApproval();
  if (principal.kind === "password") return signInRequired();
  return forbidden();
}

// The error a route's access level gives this principal, or null when it may go ahead.
//   public   anyone; session  any signed-in principal, pending included
//   read     readers;  write  members and admins;  admin  admins only
export function accessError(principal, level) {
  switch (level) {
    case "public":
      return null;
    case "session":
      return isSignedIn(principal) ? null : unauthenticated();
    case "read":
      return canRead(principal) ? null : denial(principal);
    case "write":
      return canWrite(principal) ? null : denial(principal);
    default:
      return isAdmin(principal) ? null : denial(principal);
  }
}
