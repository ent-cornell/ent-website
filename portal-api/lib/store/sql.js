// Small helpers shared by the store modules. Every statement is parameterized; table and
// column names come from fixed lists and go through ident().
import { ident } from "./tables.js";

export function isPlainObject(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

export function iso(value) {
  return value instanceof Date ? value.toISOString() : (value ?? null);
}

// columns: [{ column, type, value }], type being the SQL cast ("text", "text[]", "jsonb").
export async function insertRow(db, table, columns) {
  const names = columns.map((column) => ident(column.column));
  const values = columns.map((column, index) => `$${index + 1}::${column.type}`);
  await db.query(
    `insert into ${ident(table)} (${names.join(", ")}) values (${values.join(", ")})`,
    columns.map((column) => column.value),
  );
}

export function updateRow(db, table, id, columns) {
  const sets = columns.map(
    (column, index) => `${ident(column.column)} = $${index + 2}::${column.type}`,
  );
  return db.query(`update ${ident(table)} set ${sets.join(", ")} where id = $1`, [
    id,
    ...columns.map((column) => column.value),
  ]);
}

// Unknown keys are refused rather than dropped, so a caller's typo fails loudly.
export function unknownKeys(input, allowed) {
  return Object.keys(input).filter((key) => input[key] !== undefined && !allowed.has(key));
}

export function optionalString(value) {
  if (value === null || value === undefined || value === "") return null;
  return typeof value === "string" ? value : undefined;
}

// A Date or an ISO string; undefined when it is neither.
export function toDate(value) {
  const date = value instanceof Date ? value : typeof value === "string" ? new Date(value) : null;
  return date && !Number.isNaN(date.getTime()) ? date : undefined;
}
