import {
  ADJUSTMENT_LABELS,
  type AdjustmentKind,
  type LedgerMovement,
  adjustmentDelta,
  averageCost,
  stockOnHand,
} from "@sammys/core";
import type { Movement } from "./rows";
import { type WebMutation, type WriteContext, insertOf } from "./write";

export class AdjustmentError extends Error {
  override name = "AdjustmentError";
}

/**
 * The website's version of the app's adjustStock (apps/mobile/lib/stock/adjust.ts):
 * a recount or a loss is a new movement (rule 4) carrying the current average
 * cost. The ledger is what the server had when the page loaded; a sale still
 * waiting on a phone will land after this and is counted on top, as on the app.
 */
export function adjustmentChange(
  ctx: WriteContext,
  productId: string,
  movements: readonly Movement[],
  input: { readonly kind: AdjustmentKind; readonly entered: number; readonly note: string },
): WebMutation {
  const ledger: LedgerMovement[] = movements
    .filter((m) => m.product_id === productId && m.deleted_at === null)
    .map((m) => ({
      id: m.id,
      occurredAt: m.occurred_at,
      qty: m.qty,
      type: m.type,
      unitCostUsdCents: m.unit_cost_usd_cents,
    }));
  const delta = adjustmentDelta(input.kind, stockOnHand(ledger), input.entered);
  if (delta === 0) throw new AdjustmentError("That matches what the records show. Nothing to change.");
  return insertOf(ctx, "stock_movements", {
    product_id: productId,
    occurred_at: ctx.now,
    qty: delta,
    type: input.kind,
    unit_cost_usd_cents: averageCost(ledger),
    ref_table: null,
    ref_id: null,
    reason: input.note.trim() || ADJUSTMENT_LABELS[input.kind],
  });
}
