// npm run db:migrate: applies the new files in db/migrations to DATABASE_URL (by default the
// local container). Re-running is a no-op; an applied file that changed stops the run.
import { migrate } from "../db/migrate.js";
import { resolveConnectionString } from "../lib/store/pool.js";
import { describeTarget, out, reportError } from "./cli.js";

try {
  const url = resolveConnectionString();
  out(`Migrating ${describeTarget(url)}`);
  const applied = await migrate({ connectionString: url, log: (line) => out(`  ${line}`) });
  out(applied.length > 0 ? `Applied ${applied.length} migration(s).` : "Already up to date.");
} catch (error) {
  reportError(error);
}
