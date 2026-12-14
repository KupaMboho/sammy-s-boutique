/**
 * The few places a Postgres row differs from the same row in SQLite, and the
 * conversion back to the device shape on pull (ADR-017).
 *
 * Pushing turns 0/1 into true/false (toRemotePayload). Pulling turns them back and
 * rewrites timestamps (fromRemoteRow), because the device compares
 * timestamps as text: Postgres answers `2026-12-14T08:00:00+00:00`, the device
 * writes `2026-12-14T08:00:00.000Z`, and the two must sort together.
 */

import type { SyncTable } from "./types";

/** Server-only columns: the owner (RLS key) and the server's change stamp. */
export const SERVER_ONLY_COLUMNS = ["owner_id", "server_updated_at"] as const;

/** `boolean` on the server, INTEGER 0/1 on the device. */
export const BOOLEAN_COLUMNS: Partial<Record<SyncTable, readonly string[]>> = {
  products: ["is_active", "needs_review"],
  price_rules: ["is_active"],
  refunds: ["restock"],
  staff: ["is_active"],
};

const SHARED_TIMESTAMPS = ["created_at", "updated_at", "deleted_at"] as const;

/** `timestamptz` on the server, ISO-8601 UTC text (with milliseconds and Z) on the device. */
export const TIMESTAMP_COLUMNS: Partial<Record<SyncTable, readonly string[]>> = {
  sales: ["sold_at", "closed_at"],
  payments: ["paid_at"],
  refunds: ["refunded_at"],
  stock_movements: ["occurred_at"],
};

/**
 * Device-computed caches that a pull must never overwrite: each device recomputes
 * them from its own ledger (ADR-011).
 */
export const LOCAL_CACHE_COLUMNS: Partial<Record<SyncTable, readonly string[]>> = {
  products: ["avg_cost_usd_cents"],
};

function toIsoUtc(value: unknown): unknown {
  if (typeof value !== "string") return value;
  const ms = Date.parse(value);
  if (Number.isNaN(ms)) return value;
  return new Date(ms).toISOString();
}

/** A row as the server returned it, turned into the shape the device stores. */
export function fromRemoteRow(
  table: SyncTable,
  row: Readonly<Record<string, unknown>>,
): Record<string, unknown> {
  const out: Record<string, unknown> = { ...row };
  for (const column of SERVER_ONLY_COLUMNS) delete out[column];

  for (const column of BOOLEAN_COLUMNS[table] ?? []) {
    const value = out[column];
    if (typeof value === "boolean") out[column] = value ? 1 : 0;
  }
  for (const column of [...SHARED_TIMESTAMPS, ...(TIMESTAMP_COLUMNS[table] ?? [])]) {
    if (column in out) out[column] = toIsoUtc(out[column]);
  }
  return out;
}

/** A queued payload as the server should receive it: 0/1 flags become booleans. */
export function toRemotePayload(
  table: SyncTable,
  payload: Readonly<Record<string, unknown>>,
): Record<string, unknown> {
  const out: Record<string, unknown> = { ...payload };
  for (const column of BOOLEAN_COLUMNS[table] ?? []) {
    const value = out[column];
    if (value === 0 || value === 1) out[column] = value === 1;
  }
  return out;
}
