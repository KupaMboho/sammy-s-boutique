import {
  ADJUSTMENT_LABELS,
  type AdjustmentKind,
  type RestockCandidate,
  adjustmentDelta,
  averageCost,
  lowStockLevel,
  stockOnHand,
} from "@sammys/core";
import type { Db } from "../db/port";
import { type WriteContext, insertRow, shared } from "../db/writeLocal";
import { loadLedger } from "./costs";

export class AdjustmentError extends Error {
  override name = "AdjustmentError";
}

/**
 * Records a recount or a loss as a new movement (rule 4: stock is never edited).
 * The movement carries the current average cost, so Phase 3 can value what was
 * lost; it never changes the average itself. Returns the signed quantity moved.
 */
export async function adjustStock(
  db: Db,
  ctx: WriteContext,
  input: {
    readonly productId: string;
    readonly kind: AdjustmentKind;
    /** Recount: the number counted. Others: how many to take out. */
    readonly entered: number;
    readonly note: string | null;
  },
): Promise<number> {
  let delta = 0;
  await db.transaction(async () => {
    const ledger = await loadLedger(db, input.productId);
    delta = adjustmentDelta(input.kind, stockOnHand(ledger), input.entered);
    if (delta === 0) throw new AdjustmentError("That matches what the app has. Nothing to change.");
    await insertRow(db, ctx, "stock_movements", {
      id: ctx.newId(),
      ...shared(ctx),
      product_id: input.productId,
      occurred_at: ctx.now,
      qty: delta,
      type: input.kind,
      unit_cost_usd_cents: averageCost(ledger),
      ref_table: null,
      ref_id: null,
      reason: input.note?.trim() || ADJUSTMENT_LABELS[input.kind],
    });
  });
  return delta;
}

/** Stock on hand from the ledger (rule 4). */
export async function productOnHand(db: Db, productId: string): Promise<number> {
  const row = await db.first<{ n: number }>(
    "select coalesce(sum(qty), 0) as n from stock_movements where product_id = $id and deleted_at is null",
    { $id: productId },
  );
  return row?.n ?? 0;
}

export interface MovementHistoryItem {
  readonly id: string;
  readonly occurredAt: string;
  readonly qty: number;
  readonly type: string;
  readonly reason: string | null;
}

export async function movementHistory(
  db: Db,
  productId: string,
  limit = 50,
): Promise<MovementHistoryItem[]> {
  const rows = await db.all<{
    id: string;
    occurred_at: string;
    qty: number;
    type: string;
    reason: string | null;
  }>(
    `select id, occurred_at, qty, type, reason from stock_movements
     where product_id = $id and deleted_at is null
     order by occurred_at desc, rowid desc limit $limit`,
    { $id: productId, $limit: limit },
  );
  return rows.map((r) => ({
    id: r.id,
    occurredAt: r.occurred_at,
    qty: r.qty,
    type: r.type,
    reason: r.reason,
  }));
}

/** Every active product with what the restock list needs. */
export async function loadRestockCandidates(db: Db): Promise<RestockCandidate[]> {
  const rows = await db.all<{
    name: string;
    variant: string | null;
    on_hand: number;
    reorder_level: number | null;
    low_default: number | null;
    pack_size: number;
    list_cost_zar_cents: number | null;
  }>(
    `select p.name, p.variant, p.reorder_level, p.pack_size, p.list_cost_zar_cents,
            (select low_stock_default from settings where deleted_at is null limit 1) as low_default,
            coalesce((select sum(m.qty) from stock_movements m where m.product_id = p.id and m.deleted_at is null), 0) as on_hand
     from products p where p.deleted_at is null and p.is_active = 1
     order by p.name collate nocase`,
  );
  return rows.map((r) => ({
    name: r.name,
    variant: r.variant,
    onHand: r.on_hand,
    level: lowStockLevel(r.reorder_level, r.low_default ?? 3),
    packSize: r.pack_size,
    listCostZarCents: r.list_cost_zar_cents,
  }));
}
