import type { SQLiteDatabase } from "expo-sqlite";
import { newId } from "./db/ids";

export interface DeviceRow {
  readonly id: string;
  readonly receipt_prefix: string;
}

/**
 * This install's identity: the `device_id` stamped on every row (rule 6) and the
 * receipt-number prefix that keeps receipts unique across the phone and tablet
 * without a server sequence. The prefix defaults from screen size and can be
 * changed in Settings before the first sale (Phase 1).
 */
export async function ensureDevice(db: SQLiteDatabase, isTablet: boolean): Promise<DeviceRow> {
  const existing = await db.getFirstAsync<DeviceRow>(
    "select id, receipt_prefix from _device limit 1",
  );
  if (existing) return existing;

  const row: DeviceRow = { id: newId(), receipt_prefix: isTablet ? "T" : "P" };
  await db.runAsync(
    "insert into _device (id, receipt_prefix, next_receipt_seq, created_at) values ($id, $prefix, 1, $now)",
    { $id: row.id, $prefix: row.receipt_prefix, $now: new Date().toISOString() },
  );
  return row;
}
