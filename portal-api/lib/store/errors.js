// StoreError is the only error the API has to understand from the store. Anything else that
// escapes the store is a bug or an outage, which the API answers with 500 server_error.
import { JOIN_FIELD_BY_TABLE } from "./tables.js";

export class StoreError extends Error {
  // code: invalid | invalid_ref | lineage_cycle | conflict | version_conflict | not_found
  constructor(code, message, details = {}) {
    super(message);
    this.name = "StoreError";
    this.code = code;
    this.details = details;
  }
}

export function notFound(what, id) {
  return new StoreError("not_found", `No ${what} with that id.`, { id });
}

export function versionConflict(currentVersion) {
  return new StoreError("version_conflict", "Someone else changed this record first.", {
    currentVersion,
  });
}

export function invalid(message, details) {
  return new StoreError("invalid", message, details);
}

export function lineageCycle() {
  return new StoreError(
    "lineage_cycle",
    "That big would make a loop in the lineage (yourself, or one of your littles).",
    { field: "bigId" },
  );
}

// Unique indexes whose column name is not the field name.
const UNIQUE_FIELDS = {
  people_email_key: "email",
  people_netid_key: "netid",
  pledge_classes_name_key: "name",
  ventures_name_key: "name",
};

// A live venture already has a name with the same key (ventureNameKey in lib/schema.js).
export function ventureNameTaken() {
  return new StoreError("conflict", "A venture with that name is already listed.", {
    field: "name",
    reason: "already_listed",
  });
}

function camelCase(snake) {
  return snake.replace(/_([a-z])/g, (_, letter) => letter.toUpperCase());
}

// Postgres names constraints <table>_<column>_<suffix>: "accounts_verified_via_check" on
// table accounts is the field verifiedVia.
function constraintField(error, suffix) {
  const { constraint, table } = error;
  if (!constraint || !table || !constraint.startsWith(`${table}_`)) return undefined;
  if (!constraint.endsWith(suffix)) return undefined;
  return camelCase(constraint.slice(table.length + 1, -suffix.length));
}

function uniqueField(error) {
  if (UNIQUE_FIELDS[error.constraint]) return UNIQUE_FIELDS[error.constraint];
  if (error.constraint?.endsWith("_pkey")) return "id";
  return constraintField(error, "_key");
}

// Translates the Postgres errors a caller can cause into StoreErrors. Messages and details
// never carry values: Postgres puts the offending row in error.detail, and that row can be
// member data.
export function toStoreError(error) {
  if (error instanceof StoreError || typeof error?.code !== "string") return error;
  switch (error.code) {
    case "23505": {
      if (error.constraint === "ventures_name_key") return ventureNameTaken();
      const field = uniqueField(error);
      return new StoreError("conflict", "That value is already used by another record.", {
        field,
      });
    }
    case "23503": {
      const field = JOIN_FIELD_BY_TABLE[error.table] ?? constraintField(error, "_fkey");
      return new StoreError("invalid_ref", "A linked record does not exist.", { field, ids: [] });
    }
    case "23514":
      if (error.message === "lineage_cycle") return lineageCycle();
      return new StoreError("invalid", "A value is out of range.", {
        field: constraintField(error, "_check"),
      });
    case "23502":
      return new StoreError("invalid", "A required value is missing.", {
        field: error.column ? camelCase(error.column) : undefined,
      });
    default:
      // Class 22 is "data exception": a malformed date, number or array.
      if (error.code.startsWith("22")) {
        return new StoreError("invalid", "A value has the wrong format.", { reason: "format" });
      }
      return error;
  }
}
