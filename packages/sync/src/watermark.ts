/**
 * Pull watermarks — one per table, the server `recorded_at` of the newest row this
 * device has already pulled. Pulling is then just "give me rows where recorded_at >
 * watermark," which is what makes the append-only model tractable for sync
 * (DECISIONS.md ADR-001): there's never a row to merge, only new rows to fetch.
 */

export type WatermarkStore = Readonly<Record<string, string | null>>;

export function getWatermark(store: WatermarkStore, table: string): string | null {
  return store[table] ?? null;
}

/**
 * The next watermark for a table is the max `recorded_at` across the rows just
 * pulled — never "now," because a slow-to-commit row on the server can have a
 * `recorded_at` earlier than when this pull ran, and advancing past it would skip
 * it forever.
 */
export function nextWatermarkFromRows(
  rows: readonly { readonly recorded_at: string }[],
  currentWatermark: string | null,
): string | null {
  if (rows.length === 0) return currentWatermark;

  let max = currentWatermark;
  for (const row of rows) {
    if (max === null || Date.parse(row.recorded_at) > Date.parse(max)) {
      max = row.recorded_at;
    }
  }
  return max;
}

export function advanceWatermark(
  store: WatermarkStore,
  table: string,
  next: string | null,
): WatermarkStore {
  if (next === null) return store;
  return { ...store, [table]: next };
}
