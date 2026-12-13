import type { SQLiteBindValue } from "expo-sqlite";

/**
 * Coerces a JS value into something SQLite binds: booleans → 0/1, undefined → null,
 * objects → JSON text. Kept from the EBC POS.
 */
export function toSqliteValue(value: unknown): SQLiteBindValue {
  if (value === undefined || value === null) return null;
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
