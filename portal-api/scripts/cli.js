// Shared bits of the db:* scripts. Operator output goes to stdout through out(); errors go
// to stderr and set the exit code, so a script still closes its connections.
import { isAbsolute, resolve } from "node:path";

export function out(line = "") {
  process.stdout.write(`${line}\n`);
}

// npm runs scripts from portal-api; INIT_CWD is the folder the command was typed in.
export function resolveUserPath(file) {
  return isAbsolute(file) ? file : resolve(process.env.INIT_CWD ?? process.cwd(), file);
}

// host:port/database, leaving out the user and password.
export function describeTarget(connectionString) {
  const url = new URL(connectionString);
  return `${url.hostname}:${url.port || "5432"}${url.pathname}`;
}

// StoreError and MigrationError details name collections, ids and fields, never values; a
// validation error's fields map a record's path (people.3.email) to what is wrong with it.
export function reportError(error) {
  const code = error?.code ? ` [${error.code}]` : "";
  console.error(`Error${code}: ${error?.message ?? String(error)}`);
  if (error?.details && Object.keys(error.details).length > 0) {
    console.error(`Details: ${JSON.stringify(error.details)}`);
  }
  if (error?.fields && Object.keys(error.fields).length > 0) {
    console.error(`Fields: ${JSON.stringify(error.fields)}`);
  }
  process.exitCode = 1;
}

export function printCounts(counts, verb) {
  for (const [collection, count] of Object.entries(counts)) out(`  ${collection}: ${verb(count)}`);
}
