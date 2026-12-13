import type { SQLiteBindValue } from "expo-sqlite";

/**
 * Coerces an arbitrary JS value pulled from a server row or a local payload into
 * something SQLite's bind params actually accept. Booleans become 0/1 (SQLite has
 * no boolean type), undefined becomes null, and anything else object-shaped
 * (nested JSON — e.g. a payload's own object fields) gets stringified rather than
 * silently dropped or throwing at bind time.
 */
export function toSqliteValue(value: unknown): SQLiteBindValue {
  if (value === undefined) return null;
  if (value === null) return null;
  if (typeof value === "boolean") return value ? 1 : 0;
  if (typeof value === "string" || typeof value === "number") return value;
  if (value instanceof Uint8Array) return value;
  return JSON.stringify(value);
}

export function toSqliteParams(row: Record<string, unknown>): Record<string, SQLiteBindValue> {
  const params: Record<string, SQLiteBindValue> = {};
  for (const [key, value] of Object.entries(row)) {
    params[`$${key}`] = toSqliteValue(value);
  }
  return params;
}
