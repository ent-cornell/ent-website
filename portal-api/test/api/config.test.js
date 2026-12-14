import { describe, expect, it } from "vitest";
import { loadConfig } from "../../lib/config.js";
import { DEFAULT_DATABASE_URL } from "../../lib/store/pool.js";
import { testEnv } from "../helpers/app.js";

describe("loadConfig", () => {
  it("reads every variable", async () => {
    const env = await testEnv({
      PORTAL_ALLOWED_ORIGINS: "https://A.example/, https://b.example",
      PORTAL_PUBLIC_URL: "https://portal.example/",
    });
    const config = loadConfig(env);
    expect(config).toMatchObject({
      onVercel: false,
      databaseUrl: env.DATABASE_URL,
      sessionSecret: env.PORTAL_SESSION_SECRET,
      passwordHash: env.PORTAL_PASSWORD_HASH,
      adminPasswordHash: env.PORTAL_ADMIN_PASSWORD_HASH,
      googleClientId: env.GOOGLE_CLIENT_ID,
      publicUrl: "https://portal.example",
      errors: [],
      warnings: [],
    });
    expect(config.allowedOrigins).toEqual([
      "https://a.example",
      "https://b.example",
      "http://localhost:3000",
      "http://127.0.0.1:3000",
    ]);
    expect(Object.isFrozen(config)).toBe(true);
  });

  it("defaults for local development, with warnings instead of errors", () => {
    const config = loadConfig({});
    expect(config).toMatchObject({
      databaseUrl: DEFAULT_DATABASE_URL,
      passwordHash: null,
      adminPasswordHash: null,
      googleClientId: null,
      publicUrl: "https://www.entcornell.com",
      errors: [],
      warnings: ["PORTAL_PASSWORD_HASH", "PORTAL_SESSION_SECRET"],
    });
    expect(Buffer.byteLength(config.sessionSecret)).toBeGreaterThanOrEqual(32);
    expect(config.allowedOrigins).toEqual([
      "https://www.entcornell.com",
      "https://entcornell.com",
      "http://localhost:3000",
      "http://127.0.0.1:3000",
    ]);
  });

  it("reads CRON_SECRET only when it has at least 16 characters", () => {
    expect(loadConfig({}).cronSecret).toBeNull();
    expect(loadConfig({ CRON_SECRET: "fifteen-chars-x" }).cronSecret).toBeNull();
    expect(loadConfig({ CRON_SECRET: " sixteen-chars-xx " }).cronSecret).toBe("sixteen-chars-xx");
    expect(loadConfig({ VERCEL: "1" }).errors).not.toContain("CRON_SECRET");
  });

  it("requires the database, session secret and brother password on Vercel", () => {
    const config = loadConfig({ VERCEL: "1" });
    expect(config.errors).toEqual([
      "DATABASE_URL",
      "PORTAL_PASSWORD_HASH",
      "PORTAL_SESSION_SECRET",
    ]);
    expect(config.allowedOrigins).toEqual(["https://www.entcornell.com", "https://entcornell.com"]);
  });

  it("needs TLS with a checked certificate to a database on another machine on Vercel", async () => {
    const onVercel = async (url) =>
      loadConfig(await testEnv({ VERCEL: "1", DATABASE_URL: url })).errors;
    const remote = "postgres://user:pw@db.example.com:5432/ent";
    for (const unsafe of [
      remote,
      `${remote}?sslmode=disable`,
      `${remote}?sslmode=allow`,
      `${remote}?sslmode=no-verify`,
      "not a connection string",
    ]) {
      expect(await onVercel(unsafe)).toEqual(["DATABASE_URL"]);
    }
    // pg checks the certificate for prefer and require too.
    for (const safe of [
      `${remote}?sslmode=require`,
      `${remote}?sslmode=verify-full&channel_binding=require`,
      `${remote}?sslmode=prefer`,
      `${remote}?ssl=true`,
      "postgres://user:pw@127.0.0.1:5432/ent",
      "postgres://user:pw@localhost/ent",
    ]) {
      expect(await onVercel(safe)).toEqual([]);
    }
    // Off Vercel the local container needs no TLS.
    expect(loadConfig(await testEnv({ DATABASE_URL: remote })).errors).toEqual([]);
  });

  it("refuses a short secret, malformed hashes and a bad public URL", async () => {
    const env = await testEnv({
      PORTAL_SESSION_SECRET: "too-short",
      PORTAL_PASSWORD_HASH: "plaintext",
      PORTAL_ADMIN_PASSWORD_HASH: "scrypt:1:2:3",
      PORTAL_PUBLIC_URL: "javascript:alert(1)",
    });
    expect(loadConfig(env).errors.sort()).toEqual(
      [
        "PORTAL_ADMIN_PASSWORD_HASH",
        "PORTAL_PASSWORD_HASH",
        "PORTAL_PUBLIC_URL",
        "PORTAL_SESSION_SECRET",
      ].sort(),
    );
  });

  it("never puts a value in its error list", async () => {
    const env = await testEnv({ VERCEL: "1", PORTAL_SESSION_SECRET: "short-secret-value" });
    const text = JSON.stringify(loadConfig(env).errors);
    expect(text).not.toContain("short-secret-value");
    expect(text).not.toContain("scrypt");
  });
});
