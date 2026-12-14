// Admin tools: the audit log, deleted records, the two passwords, the announcement, and export
// and import.
import { COLLECTIONS, LIMITS } from "../schema.js";
import { hashPassword, verifyPassword } from "../auth/password.js";
import { issueSession } from "../auth/session.js";
import { invalid } from "../http/errors.js";
import { intParam } from "../http/request.js";
import { validateBody, validateImport } from "../validate.js";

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
// settings (which wins over the environment) and bumps the session epoch, which signs everyone
// out; the admin who made the change gets a fresh session.
export async function changePassword(ctx) {
  const { kind, password } = validateBody(PASSWORD_FIELDS, ctx.body);
  const settings = await ctx.settings();
  const otherHash =
    kind === "brother"
      ? settings.adminPasswordHash || ctx.config.adminPasswordHash
      : settings.passwordHash || ctx.config.passwordHash;
  // The same password for both would make the admin one unreachable: login tries brother first.
  if (otherHash && (await verifyPassword(password, otherHash))) {
    throw invalid("Use different passwords for brothers and admins.", {
      password: "same as the other password",
    });
  }
  const hash = await hashPassword(password);
  const actor = ctx.principal.actor;
  await ctx.store.settings.set(
    kind === "brother" ? { passwordHash: hash } : { adminPasswordHash: hash },
    { actor },
  );
  const epoch = Number(await ctx.store.settings.bumpEpoch({ actor }));
  const { cookie } = issueSession({
    kind: ctx.principal.kind,
    accountId: ctx.principal.account?.id,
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
// GET /admin/export returns; deleted records in it are skipped.
export async function importAll(ctx) {
  const extra = Object.keys(ctx.body).filter((key) => key !== "collections");
  if (extra.length > 0) {
    throw invalid(
      "Send only { collections }.",
      Object.fromEntries(extra.map((key) => [key, "unknown field"])),
    );
  }
  const { collections, skipped } = validateImport(ctx.body.collections);
  const imported = await ctx.store.importCollections(collections, { actor: ctx.principal.actor });
  await ctx.audit("admin.import", { details: { imported, skipped } });
  return { body: { imported, skipped } };
}
