// Every endpoint under /api/portal. Each entry says:
//   access   who may call it (lib/access.js): public, session, read, write or admin
//   body     "json" (a JSON object, at most `limit` bytes) or "bytes" (raw, for photos)
//   header   false for the endpoints a plain <img>, a monitor, a public page or Vercel Cron
//            calls without X-ENT-Portal: 1
//   session  false where the current session doesn't matter (signing in, health, the backup,
//            the public feed, which must answer everyone the same so the CDN can cache it)
//   db       false for /health, which reaches the store itself so it can report it down
import { COLLECTIONS, LIMITS } from "./schema.js";
import { compileRoutes } from "./http/router.js";
import { listAccounts, moveProfile, updateAccount } from "./handlers/accounts.js";
import {
  changePassword,
  exportAll,
  importAll,
  listAudit,
  listDeleted,
  saveSettings,
} from "./handlers/admin.js";
import {
  checkInvite,
  getSession,
  googleSignIn,
  login,
  logout,
  redeemCode,
  switchGoogle,
} from "./handlers/auth.js";
import { runBackup } from "./handlers/backup.js";
import { getBootstrap } from "./handlers/bootstrap.js";
import { getHealth } from "./handlers/health.js";
import { createInvite, listInvites, revokeInvite } from "./handlers/invites.js";
import { getLineage } from "./handlers/lineage.js";
import { getMatches } from "./handlers/match.js";
import {
  createProfile,
  getMe,
  reviewProfile,
  updateProfile,
  updateRequest,
} from "./handlers/me.js";
import { getPhoto, uploadPhoto } from "./handlers/photos.js";
import {
  getPublicLogo,
  getPublicPersonPhoto,
  listPublicPeople,
  listPublicVentures,
} from "./handlers/public.js";
import {
  createRecord,
  deleteRecord,
  getRecord,
  listRecords,
  restoreRecord,
  updateRecord,
} from "./handlers/records.js";

const json = { body: "json", limit: LIMITS.maxBodyBytes };

export const PARAM_TESTS = {
  collection: (value) => COLLECTIONS.includes(value),
};

export const ROUTES = compileRoutes([
  {
    method: "GET",
    path: "health",
    handler: getHealth,
    access: "public",
    header: false,
    session: false,
    db: false,
  },

  // Vercel Cron; the handler checks Authorization: Bearer <CRON_SECRET> itself.
  {
    method: "GET",
    path: "cron/backup",
    handler: runBackup,
    access: "public",
    header: false,
    session: false,
  },

  {
    method: "GET",
    path: "public/ventures",
    handler: listPublicVentures,
    access: "public",
    header: false,
    session: false,
  },
  {
    method: "GET",
    path: "public/ventures/:id/logo",
    handler: getPublicLogo,
    access: "public",
    header: false,
    session: false,
  },
  {
    method: "GET",
    path: "public/people",
    handler: listPublicPeople,
    access: "public",
    header: false,
    session: false,
  },
  {
    method: "GET",
    path: "public/people/:id/photo",
    handler: getPublicPersonPhoto,
    access: "public",
    header: false,
    session: false,
  },

  { method: "GET", path: "auth/session", handler: getSession, access: "public" },
  { method: "POST", path: "auth/login", handler: login, access: "public", session: false, ...json },
  {
    method: "POST",
    path: "auth/google",
    handler: googleSignIn,
    access: "public",
    session: false,
    ...json,
  },
  { method: "POST", path: "auth/logout", handler: logout, access: "public", session: false },
  {
    method: "POST",
    path: "auth/invite",
    handler: checkInvite,
    access: "public",
    session: false,
    ...json,
  },
  // A pending account types an invite code; the handler turns away everyone else.
  { method: "POST", path: "auth/code", handler: redeemCode, access: "session", ...json },

  { method: "GET", path: "me", handler: getMe, access: "session" },
  { method: "POST", path: "me/profile", handler: createProfile, access: "write", ...json },
  { method: "PATCH", path: "me/profile", handler: updateProfile, access: "write", ...json },
  { method: "POST", path: "me/review", handler: reviewProfile, access: "write" },
  { method: "PATCH", path: "me/request", handler: updateRequest, access: "session", ...json },
  // An active member's own Google session moves the account to another Google account.
  { method: "POST", path: "me/google", handler: switchGoogle, access: "write", ...json },

  { method: "GET", path: "bootstrap", handler: getBootstrap, access: "read" },
  { method: "GET", path: "lineage", handler: getLineage, access: "read" },
  { method: "GET", path: "match", handler: getMatches, access: "read" },

  {
    method: "POST",
    path: "photos",
    handler: uploadPhoto,
    access: "write",
    body: "bytes",
    limit: LIMITS.maxPhotoBytes,
  },
  { method: "GET", path: "photos/:id", handler: getPhoto, access: "read", header: false },

  { method: "GET", path: "admin/audit", handler: listAudit, access: "admin" },
  { method: "GET", path: "admin/deleted", handler: listDeleted, access: "admin" },
  { method: "POST", path: "admin/password", handler: changePassword, access: "admin", ...json },
  { method: "PUT", path: "admin/settings", handler: saveSettings, access: "admin", ...json },
  { method: "GET", path: "admin/export", handler: exportAll, access: "admin" },
  {
    method: "POST",
    path: "admin/import",
    handler: importAll,
    access: "admin",
    body: "json",
    limit: LIMITS.maxImportBytes,
  },
  { method: "GET", path: "admin/invites", handler: listInvites, access: "admin" },
  { method: "POST", path: "admin/invites", handler: createInvite, access: "admin", ...json },
  { method: "POST", path: "admin/invites/:id/revoke", handler: revokeInvite, access: "admin" },
  { method: "GET", path: "admin/accounts", handler: listAccounts, access: "admin" },
  { method: "PATCH", path: "admin/accounts/:id", handler: updateAccount, access: "admin", ...json },
  {
    method: "POST",
    path: "admin/accounts/:id/move",
    handler: moveProfile,
    access: "admin",
    ...json,
  },

  { method: "GET", path: ":collection", handler: listRecords, access: "read" },
  { method: "POST", path: ":collection", handler: createRecord, access: "write", ...json },
  { method: "GET", path: ":collection/:id", handler: getRecord, access: "read" },
  { method: "PATCH", path: ":collection/:id", handler: updateRecord, access: "write", ...json },
  { method: "DELETE", path: ":collection/:id", handler: deleteRecord, access: "admin" },
  { method: "POST", path: ":collection/:id/restore", handler: restoreRecord, access: "admin" },
]);
