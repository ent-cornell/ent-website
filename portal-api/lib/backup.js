// Daily backups: the same JSON as GET /admin/export, written to the private Vercel Blob store as
// backups/ent-portal-<UTC time>.json, keeping the newest BACKUPS_KEPT. The blob client is
// injected ({ put, list, del } with @vercel/blob's signatures), so tests use a fake.
//
//   const result = await writeBackup({ store, blob, now }); // { pathname, deleted }
//
// Backups are only ever written with access "private": a store that refuses it makes the run
// fail rather than fall back to a public file. Old backups are pruned only after the new one is
// saved, and only files whose names this module writes are counted or deleted.
const BACKUP_PREFIX = "backups/";
export const BACKUPS_KEPT = 35;
const BACKUP_NAME = /^backups\/ent-portal-\d{4}-\d{2}-\d{2}T\d{6}Z\.json$/;

// backups/ent-portal-2026-12-13T090512Z.json: names sort in time order.
export function backupName(date) {
  const stamp = date
    .toISOString()
    .replace(/\.\d+Z$/, "Z")
    .replaceAll(":", "");
  return `${BACKUP_PREFIX}ent-portal-${stamp}.json`;
}

// The stage a failure happened at goes into its error, so the log can say where it broke.
class BackupError extends Error {
  constructor(stage, cause) {
    super(`backup failed at ${stage}`, { cause });
    this.name = "BackupError";
    this.stage = stage;
  }
}

async function step(stage, run) {
  try {
    return await run();
  } catch (error) {
    throw new BackupError(stage, error);
  }
}

async function listBackups(blob) {
  const found = [];
  let cursor;
  do {
    const page = await blob.list({ prefix: BACKUP_PREFIX, cursor });
    found.push(...(page.blobs ?? []));
    cursor = page.hasMore && page.cursor ? page.cursor : undefined;
  } while (cursor);
  return found.filter((item) => BACKUP_NAME.test(item.pathname));
}

async function pruneBackups(blob) {
  const backups = await listBackups(blob);
  backups.sort((a, b) => (a.pathname < b.pathname ? 1 : a.pathname > b.pathname ? -1 : 0));
  const old = backups.slice(BACKUPS_KEPT);
  if (old.length > 0) await blob.del(old.map((item) => item.url));
  return old.length;
}

export async function writeBackup({ store, blob, now }) {
  const data = await step("export", () => store.exportAll());
  const pathname = backupName(now());
  await step("put", () =>
    blob.put(pathname, JSON.stringify(data), {
      access: "private",
      contentType: "application/json",
      addRandomSuffix: false,
      allowOverwrite: false,
    }),
  );
  const deleted = await step("prune", () => pruneBackups(blob));
  return { pathname, deleted };
}

// What a failed run logs: the stage and the error's code or class, never its message, which can
// carry a URL or a value.
export function backupFailureCode(error) {
  const stage = error instanceof BackupError ? error.stage : "run";
  const cause = error instanceof BackupError ? error.cause : error;
  let code = typeof cause?.code === "string" ? cause.code : null;
  if (!code) {
    const className = cause?.constructor?.name;
    code = className && className !== "Error" ? className : (cause?.name ?? "error");
  }
  return `${stage}:${String(code)
    .replace(/[^\w.-]/g, "")
    .slice(0, 60)}`;
}
