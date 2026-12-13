/**
 * Voiding a completed sale (BRIEF §7.1, manager-PIN gated per §5.3).
 *
 * The schema's CHECK constraints forbid a negative `qty` or `unit_price_cents` on
 * transaction_lines (CLAUDE.md rule 5's append-only model has no notion of a
 * "negative sale" — a correction is a new event, not an inverted one). So a void
 * cannot be represented as "the same lines with a minus sign." Instead, a void
 * transaction carries the *same* qty/price as the original (for audit visibility —
 * you can see exactly what was voided) with a 100% line discount, netting every
 * line — and the whole transaction — to zero. That zero is what lets the void skip
 * the payment-total-matching rule entirely (no cash needs to move for a same-shift
 * correction), while still leaving a complete, non-negative, constraint-satisfying
 * record of what happened.
 *
 * Refund (money actually handed back for a return after the fact) is a different
 * action with real payment reversal — not built here; voiding is the "this should
 * never have been rung up" correction, not the "customer brought it back" one.
 */

import { type CartLineInput, type CartTotals, computeCartTotals } from "./cart";

export interface VoidableLine {
  readonly variantId: string;
  readonly description: string;
  readonly qty: number;
  readonly unitPriceCents: number;
}

/** Every line, same qty/price, discounted to zero — see the module doc for why. */
export function buildVoidLines(originalLines: readonly VoidableLine[]): readonly CartLineInput[] {
  return originalLines.map((line) => ({
    variantId: line.variantId,
    description: `Void — ${line.description}`,
    qty: line.qty,
    unitPriceCents: line.unitPriceCents,
    discountCents: line.qty * line.unitPriceCents,
    taxRateBp: 0,
  }));
}

export interface VoidTotals extends CartTotals {}

/** Always nets to zero by construction — asserted, not just hoped for. */
export function computeVoidTotals(originalLines: readonly VoidableLine[]): VoidTotals {
  const totals = computeCartTotals(buildVoidLines(originalLines));
  if (totals.totalCents !== 0) {
    throw new Error(`Void totals must net to zero, got ${totals.totalCents} — this is a bug, not user input.`);
  }
  return totals;
}

export interface StockReversalMovement {
  readonly variantId: string;
  readonly qtyDelta: number;
}

/** Puts sold stock back — the mirror of the `sold` movement the original sale wrote. */
export function buildStockReversals(originalLines: readonly VoidableLine[]): readonly StockReversalMovement[] {
  return originalLines.map((line) => ({ variantId: line.variantId, qtyDelta: line.qty }));
}
