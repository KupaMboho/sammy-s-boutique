/**
 * Refunding against a prior receipt (BRIEF §7.1, manager-PIN gated per §5.3).
 *
 * Shares its zero-net line math with void.ts, for the same schema reason: a
 * transaction_line can't carry a negative qty or unit_price, so "the refunded
 * amount" can't live in the line/subtotal/total the way it would in a system that
 * allows negative rows. It's kept as its own module rather than sharing void.ts's
 * functions directly — void and refund are different business events (a mistaken
 * ring-up that never should have counted, vs. money genuinely handed back for a
 * return) that only coincide on the math, not the meaning; conflating the two
 * modules would make the difference between them harder to see, not easier.
 *
 * The one real difference from void: a refund is partial-quantity-aware (a
 * customer can return 1 of 2 items bought) and it DOES move real money — a
 * `payments` row with `direction: 'out'` for the actual amount, which is exactly
 * why the transaction it produces still needs to net its `total_cents` to zero:
 * the deferred total-validation trigger skips the payment-sum check only when
 * total_cents is zero, and that's what lets a real, non-zero payment amount and a
 * zero transaction total coexist validly on the same row.
 */

import { type CartLineInput, computeCartTotals } from "./cart";

export interface RefundableLine {
  readonly variantId: string;
  readonly description: string;
  /** The quantity being refunded now — may be less than what was originally sold. */
  readonly qty: number;
  readonly unitPriceCents: number;
}

export function buildRefundLines(lines: readonly RefundableLine[]): readonly CartLineInput[] {
  return lines.map((line) => ({
    variantId: line.variantId,
    description: `Refund — ${line.description}`,
    qty: line.qty,
    unitPriceCents: line.unitPriceCents,
    discountCents: line.qty * line.unitPriceCents,
    taxRateBp: 0,
  }));
}

export interface RefundResult {
  readonly totalCents: number;
  /** The real amount to hand back — computed independently of the zeroed transaction total. */
  readonly refundAmountCents: number;
}

export function computeRefund(lines: readonly RefundableLine[]): RefundResult {
  const totals = computeCartTotals(buildRefundLines(lines));
  if (totals.totalCents !== 0) {
    throw new Error(`Refund totals must net to zero, got ${totals.totalCents} — this is a bug, not user input.`);
  }
  const refundAmountCents = lines.reduce((sum, line) => sum + line.qty * line.unitPriceCents, 0);
  return { totalCents: totals.totalCents, refundAmountCents };
}

export interface StockReturnMovement {
  readonly variantId: string;
  readonly qtyDelta: number;
}

/** Refunded stock goes back as `sale_return`, not `void_reversal` — a real return, not an undo. */
export function buildStockReturns(lines: readonly RefundableLine[]): readonly StockReturnMovement[] {
  return lines.map((line) => ({ variantId: line.variantId, qtyDelta: line.qty }));
}

export interface RefundQtyCheck {
  readonly originalQty: number;
  readonly alreadyRefundedQty: number;
  readonly requestedQty: number;
}

export type RefundQtyValidation = { readonly ok: true } | { readonly ok: false; readonly error: string };

/**
 * A sale can be refunded in more than one visit (2 items bought, 1 returned today,
 * the other next week) — this is the guard against refunding more than was ever
 * sold, checked against what's already been refunded, not just the original qty.
 */
export function validateRefundQty(input: RefundQtyCheck): RefundQtyValidation {
  if (input.requestedQty <= 0) {
    return { ok: false, error: "Refund quantity must be positive" };
  }
  const remaining = input.originalQty - input.alreadyRefundedQty;
  if (input.requestedQty > remaining) {
    return {
      ok: false,
      error: `Only ${remaining} of ${input.originalQty} remain refundable (${input.alreadyRefundedQty} already refunded)`,
    };
  }
  return { ok: true };
}
