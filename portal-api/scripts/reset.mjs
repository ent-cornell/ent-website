// npm run db:reset -- --yes: drops the local dev database ent_portal, creates it again and
// applies every migration. It refuses any other database, any server but this machine, and
// Vercel, so it can only ever wipe local dev data.
import { databaseName, dropDatabase, ensureDatabase, migrate } from "../db/migrate.js";
import { resolveConnectionString } from "../lib/store/pool.js";
import { describeTarget, out, reportError } from "./cli.js";

const DEV_DATABASE = "ent_portal";
const LOCAL_HOSTS = new Set(["127.0.0.1", "localhost", "::1", "[::1]"]);

function checkTarget(url) {
  if (databaseName(url) !== DEV_DATABASE) {
    throw new Error(`db:reset only resets the dev database ${DEV_DATABASE}`);
  }
  if (!LOCAL_HOSTS.has(new URL(url).hostname)) {
    throw new Error("db:reset only resets a database on this machine");
  }
}

async function main() {
  if (process.env.VERCEL) throw new Error("db:reset never runs on Vercel");
  const url = resolveConnectionString();
  checkTarget(url);
  out(`Resetting ${describeTarget(url)}`);
  await dropDatabase(url);
  await ensureDatabase(url);
  const applied = await migrate({ connectionString: url, log: (line) => out(`  ${line}`) });
  out(`Done: ${applied.length} migration(s) applied to an empty ${DEV_DATABASE}.`);
}

if (process.argv.includes("--yes")) {
  await main().catch(reportError);
} else {
  reportError(
    new Error(
      `This deletes all data in the local dev database ${DEV_DATABASE}. ` +
        "To go ahead: npm run db:reset -- --yes",
    ),
  );
}
