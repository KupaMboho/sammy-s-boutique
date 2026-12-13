import { assertRate } from "@sammys/core";
import type { Db } from "../db/port";
import { type WriteContext, insertRow, shared, updateRow } from "../db/writeLocal";

export interface RateHistoryItem {
  readonly id: string;
  readonly effectiveDate: string;
  readonly zarPerUsdE4: number;
  readonly note: string | null;
}

export async function loadDefaultRate(db: Db): Promise<number> {
  const row = await db.first<{ rate: number }>(
    "select default_zar_per_usd_e4 as rate from settings where deleted_at is null limit 1",
  );
  if (!row) throw new Error("Settings are missing; restart the app");
  return row.rate;
}

export async function rateHistory(db: Db): Promise<RateHistoryItem[]> {
  const rows = await db.all<{
    id: string;
    effective_date: string;
    zar_per_usd_e4: number;
    note: string | null;
  }>(
    `select id, effective_date, zar_per_usd_e4, note from fx_rates
     where deleted_at is null order by effective_date desc, created_at desc`,
  );
  return rows.map((r) => ({
    id: r.id,
    effectiveDate: r.effective_date,
    zarPerUsdE4: r.zar_per_usd_e4,
    note: r.note,
  }));
}

/**
 * Sets the rate new purchases start from, and keeps a history row (insert-only).
 * Past purchases keep the rate they were entered at (rule 2).
 */
export async function setDefaultRate(
  db: Db,
  ctx: WriteContext,
  zarPerUsdE4: number,
  effectiveDate: string,
  note: string | null,
): Promise<void> {
  assertRate(zarPerUsdE4);
  await db.transaction(async () => {
    const settings = await db.first<{ id: string }>(
      "select id from settings where deleted_at is null limit 1",
    );
    if (!settings) throw new Error("Settings are missing; restart the app");
    await updateRow(db, ctx, "settings", settings.id, { default_zar_per_usd_e4: zarPerUsdE4 });
    await insertRow(db, ctx, "fx_rates", {
      id: ctx.newId(),
      ...shared(ctx),
      effective_date: effectiveDate,
      zar_per_usd_e4: zarPerUsdE4,
      note: note?.trim() || null,
    });
  });
}

/** Today in Harare as YYYY-MM-DD (en-CA formats dates that way). */
export function todayInHarare(now = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Africa/Harare",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(now);
}
