// GET /cron/backup: the daily backup Vercel Cron calls (crons in vercel.json). It needs
// Authorization: Bearer <CRON_SECRET>, which Vercel sends when the variable is set, and refuses
// every request while CRON_SECRET is unset or shorter than 16 characters (logged once per cold
// start). A failure is logged with the stage and an error code only.
import { createHash, timingSafeEqual } from "node:crypto";
import { backupFailureCode, writeBackup } from "../backup.js";
import { HttpError } from "../http/errors.js";

const digest = (value) => createHash("sha256").update(value, "utf8").digest();

function cronAuthorized(header, secret) {
  if (!secret || typeof header !== "string" || !header.startsWith("Bearer ")) return false;
  return timingSafeEqual(digest(header.slice("Bearer ".length)), digest(secret));
}

// The configurations (one per cold start) whose missing CRON_SECRET was logged already, so
// anonymous requests can't fill the logs with the same line.
const reportedMissingSecret = new WeakSet();

export async function runBackup(ctx) {
  const { cronSecret } = ctx.config;
  if (!cronSecret && !reportedMissingSecret.has(ctx.config)) {
    reportedMissingSecret.add(ctx.config);
    console.error("portal: backup refused: CRON_SECRET is missing or too short");
  }
  if (!cronAuthorized(ctx.request.headers.get("authorization"), cronSecret)) {
    throw new HttpError(401, "unauthenticated", "This endpoint is for the scheduled backup.");
  }
  let result;
  try {
    result = await writeBackup({ store: ctx.store, blob: await ctx.getBlob(), now: ctx.now });
  } catch (error) {
    console.error(`portal: backup failed (${backupFailureCode(error)})`);
    throw new HttpError(500, "backup_failed", "The backup failed. See the function logs.");
  }
  return { body: { ok: true, backup: result.pathname, deleted: result.deleted } };
}
