import { zarToUsdCents } from "@sammys/core";
import type { Db } from "../db/port";
import { type WriteContext, insertRow, shared } from "../db/writeLocal";
import { refreshAverageCache } from "./costs";

export interface OpeningRow {
  readonly productId: string;
  readonly name: string;
  readonly variant: string | null;
  readonly onHand: number;
  /** Already counted: the opening count is done once per product. */
  readonly counted: boolean;
  /** Pre-fill for "cost each": list cost at the default rate, or null if unknown. */
  readonly suggestedCostCents: number | null;
}

export async function listOpeningRows(db: Db): Promise<OpeningRow[]> {
  const rows = await db.all<{
    id: string;
    name: string;
    variant: string | null;
    list_cost_zar_cents: number | null;
    rate: number | null;
    on_hand: number;
    counted: number;
  }>(
    `select p.id, p.name, p.variant, p.list_cost_zar_cents,
            (select default_zar_per_usd_e4 from settings where deleted_at is null limit 1) as rate,
            coalesce((select sum(m.qty) from stock_movements m where m.product_id = p.id and m.deleted_at is null), 0) as on_hand,
            exists (select 1 from stock_movements m where m.product_id = p.id and m.type = 'opening' and m.deleted_at is null) as counted
     from products p left join categories c on c.id = p.category_id
     where p.deleted_at is null and p.is_active = 1
     order by coalesce(c.sort_order, 999), p.name collate nocase`,
  );
  return rows.map((r) => ({
    productId: r.id,
    name: r.name,
    variant: r.variant,
    onHand: r.on_hand,
    counted: r.counted === 1,
    suggestedCostCents:
      r.list_cost_zar_cents !== null && r.rate !== null
        ? zarToUsdCents(r.list_cost_zar_cents, r.rate)
        : null,
  }));
}

export class OpeningStockError extends Error {
  override name = "OpeningStockError";
}

/**
 * Records the first count of a product: an `opening` movement carrying its cost,
 * which seeds the weighted average (ADR-011). Once per product; later corrections
 * are stock adjustments (Phase 2), so the opening figure stays what she counted.
 */
export async function recordOpeningCount(
  db: Db,
  ctx: WriteContext,
  productId: string,
  qty: number,
  unitCostUsdCents: number | null,
): Promise<void> {
  if (!Number.isInteger(qty) || qty <= 0) throw new OpeningStockError("Count must be 1 or more");
  await db.transaction(async () => {
    const existing = await db.first<{ n: number }>(
      `select count(*) as n from stock_movements
       where product_id = $id and type = 'opening' and deleted_at is null`,
      { $id: productId },
    );
    if ((existing?.n ?? 0) > 0)
      throw new OpeningStockError("This product has already been counted");
    await insertRow(db, ctx, "stock_movements", {
      id: ctx.newId(),
      ...shared(ctx),
      product_id: productId,
      occurred_at: ctx.now,
      qty,
      type: "opening",
      unit_cost_usd_cents: unitCostUsdCents,
      ref_table: null,
      ref_id: null,
      reason: "Opening count",
    });
    await refreshAverageCache(db, productId);
  });
}
