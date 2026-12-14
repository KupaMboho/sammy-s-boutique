/**
 * Pull watermarks: one per table, an opaque cursor naming the last row this device
 * has applied (the server's `server_updated_at` and the row id, see
 * supabaseRemote.ts). Pulling is "rows after this cursor", in server order.
 *
 * The cursor comes from the server's clock, never the device's: two devices'
 * clocks disagree, and a row stamped by a slow clock would be skipped forever.
 */

export type WatermarkStore = Readonly<Record<string, string | null>>;

export function getWatermark(store: WatermarkStore, table: string): string | null {
  return store[table] ?? null;
}

export function advanceWatermark(
  store: WatermarkStore,
  table: string,
  next: string | null,
): WatermarkStore {
  if (next === null) return store;
  return { ...store, [table]: next };
}

/** `<server_updated_at>|<id>`: the stamp is kept as the server wrote it (microseconds). */
export interface Cursor {
  readonly stamp: string;
  readonly id: string;
}

export function encodeCursor(cursor: Cursor): string {
  return `${cursor.stamp}|${cursor.id}`;
}

export function decodeCursor(watermark: string | null): Cursor | null {
  if (watermark === null) return null;
  const bar = watermark.lastIndexOf("|");
  if (bar <= 0 || bar === watermark.length - 1) return null;
  return { stamp: watermark.slice(0, bar), id: watermark.slice(bar + 1) };
}
