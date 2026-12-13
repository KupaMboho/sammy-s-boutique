import {
  type Cents,
  type LedgerMovement,
  type MovementType,
  averageCost,
  zarToUsdCents,
} from "@sammys/core";
import type { Db } from "../db/port";

export type CostSource = "average" | "list_estimate" | "unknown";

interface MovementRow {
  id: string;
  occurred_at: string;
  qty: number;
  type: MovementType;
  unit_cost_usd_cents: number | null;
}

export async function loadLedger(db: Db, productId: string): Promise<LedgerMovement[]> {
  const rows = await db.all<MovementRow>(
    `select id, occurred_at, qty, type, unit_cost_usd_cents from stock_movements
     where product_id = $id and deleted_at is null`,
    { $id: productId },
  );
  return rows.map((r) => ({
    id: r.id,
    occurredAt: r.occurred_at,
    qty: r.qty,
    type: r.type,
    unitCostUsdCents: r.unit_cost_usd_cents,
  }));
}

/**
 * The cost to snapshot on a sale line (rule 3), best source first:
 * 1. weighted average from counted/received stock (ADR-011);
 * 2. the supplier list cost (ZAR, per unit) at the default rate, marked as an
 *    estimate because neither the cost nor the rate is confirmed yet (OQ4);
 * 3. unknown: 0, marked so reports never pass it off as real profit.
 */
export async function costForSale(
  db: Db,
  productId: string,
): Promise<{ readonly costCents: Cents; readonly source: CostSource }> {
  const average = averageCost(await loadLedger(db, productId));
  if (average !== null) return { costCents: average, source: "average" };

  const row = await db.first<{ list: number | null; rate: number | null }>(
    `select p.list_cost_zar_cents as list,
            (select default_zar_per_usd_e4 from settings where deleted_at is null limit 1) as rate
     from products p where p.id = $id`,
    { $id: productId },
  );
  if (row?.list != null && row.rate != null) {
    return { costCents: zarToUsdCents(row.list, row.rate), source: "list_estimate" };
  }
  return { costCents: 0, source: "unknown" };
}

/** Recomputes the `products.avg_cost_usd_cents` cache after costed stock arrives. */
export async function refreshAverageCache(db: Db, productId: string): Promise<Cents | null> {
  const average = averageCost(await loadLedger(db, productId));
  // Local cache only: deliberately not queued for sync (ADR-011).
  await db.run("update products set avg_cost_usd_cents = $avg where id = $id", {
    $avg: average,
    $id: productId,
  });
  return average;
}
