// Admin tools: the audit log, deleted records, the two passwords, the announcement, and export
// and import.
import { COLLECTIONS, LIMITS } from "../schema.js";
import { hashPassword, verifyPassword } from "../auth/password.js";
import { activePasswordHash, issueSession, passwordStamp } from "../auth/session.js";
import { invalid } from "../http/errors.js";
import { intParam } from "../http/request.js";
import { validateBody, validateImport } from "../validate.js";
import { authorOf } from "./records.js";

const PASSWORD_FIELDS = {
  kind: {
    type: "enum",
    required: true,
    options: [{ value: "brother" }, { value: "admin" }],
  },
  password: { type: "secret", required: true, min: LIMITS.minPasswordLength, max: 1024 },
};

const SETTINGS_FIELDS = { announcement: { type: "text", max: 1000 } };

// GET /admin/audit?limit=&beforeId=: { entries }, newest first.
export async function listAudit(ctx) {
  const limit = intParam(ctx.query.get("limit"), {
    name: "limit",
    min: 1,
    max: 500,
    fallback: 200,
  });
  const beforeId = intParam(ctx.query.get("beforeId"), {
    name: "beforeId",
    min: 1,
    max: Number.MAX_SAFE_INTEGER,
    fallback: undefined,
  });
  const entries = await ctx.store.audit.list({ limit, beforeId });
  return { body: { entries } };
}

// GET /admin/deleted: { items: [{ collection, item }] }, most recently deleted first.
export async function listDeleted(ctx) {
  const deleted = await ctx.store.listDeleted();
  const items = COLLECTIONS.flatMap((collection) =>
    (deleted[collection] ?? []).map((item) => ({ collection, item })),
  );
  items.sort((a, b) => {
    const left = String(a.item.deletedAt ?? "");
    const right = String(b.item.deletedAt ?? "");
    return left < right ? 1 : left > right ? -1 : 0;
  });
  return { body: { items } };
}

// POST /admin/password { kind: "brother" | "admin", password }: stores the new hash in
// settings (which wins over the environment) and bumps the session epoch in the same
// transaction, which signs everyone out; the admin who made the change gets a fresh session.
export async function changePassword(ctx) {
  const { kind, password } = validateBody(PASSWORD_FIELDS, ctx.body);
  const settings = await ctx.settings();
  const otherHash = activePasswordHash(
    kind === "brother" ? "admin" : "password",
    settings,
    ctx.config,
  );
  // The same password for both would make the admin one unreachable: login tries brother first.
  if (otherHash && (await verifyPassword(password, otherHash))) {
    throw invalid("Use different passwords for brothers and admins.", {
      password: "same as the other password",
    });
  }
  const hash = await hashPassword(password);
  const actor = ctx.principal.actor;
  const epoch = Number(await ctx.store.settings.rotatePassword(kind, hash, { actor }));
  // The admin password session that made the change is stamped with the admin hash in force.
  const adminHash = kind === "admin" ? hash : activePasswordHash("admin", settings, ctx.config);
  const isAdminPassword = ctx.principal.kind === "admin";
  const { cookie } = issueSession({
    kind: ctx.principal.kind,
    accountId: ctx.principal.account?.id,
    pw: isAdminPassword ? passwordStamp(ctx.config.sessionSecret, adminHash) : undefined,
    epoch,
    now: ctx.now(),
    secret: ctx.config.sessionSecret,
    secure: ctx.secureCookies,
  });
  await ctx.audit("admin.password", { details: { kind } });
  return { body: { ok: true }, cookies: [cookie] };
}

// PUT /admin/settings { announcement }
export async function saveSettings(ctx) {
  const values = validateBody(SETTINGS_FIELDS, ctx.body, { mode: "patch" });
  const announcement = values.announcement ?? "";
  await ctx.store.settings.set({ announcement }, { actor: ctx.principal.actor });
  await ctx.audit("admin.settings", { details: { changed: ["announcement"] } });
  return { body: { announcement } };
}

// GET /admin/export: every record, deleted ones included, and no secrets.
export async function exportAll(ctx) {
  const data = await ctx.store.exportAll();
  await ctx.audit("admin.export");
  return { body: data };
}

// POST /admin/import { collections }: upserts by id in one transaction. Accepts what
// GET /admin/export returns; deleted records in it are skipped, as are records deleted in the
// database. A record it inserts keeps its createdAt, createdBy and reviewedAt; the admin who
// imports is the author of everything else, as for any write.
export async function importAll(ctx) {
  // exportedAt comes with an export file; it is not imported.
  const extra = Object.keys(ctx.body).filter(
    (key) => key !== "collections" && key !== "exportedAt",
  );
  if (extra.length > 0) {
    throw invalid(
      "Send only { collections }.",
      Object.fromEntries(extra.map((key) => [key, "unknown field"])),
    );
  }
  const validated = validateImport(ctx.body.collections);
  const counts = await ctx.store.importCollections(validated.collections, authorOf(ctx.principal));
  // skipped: records deleted in the file, and records deleted in the database since the export
  // (an import never rewrites or brings back a deleted record).
  const imported = {};
  const skipped = { ...validated.skipped };
  for (const [collection, { inserted, updated, skipped: deleted }] of Object.entries(counts)) {
    imported[collection] = { inserted, updated };
    if (deleted > 0) skipped[collection] = (skipped[collection] ?? 0) + deleted;
  }
  await ctx.audit("admin.import", { details: { imported, skipped } });
  return { body: { imported, skipped } };
}
