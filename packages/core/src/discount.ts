/**
 * Discount resolution.
 *
 * There is no cashier allowance and no threshold (OQ26, resolved 2026-08-29):
 * discount amounts vary case by case, so a **manager authorises and enters
 * every discount** — the approval flow lives in the UI (CheckoutWorkspace),
 * which is why nothing here decides who may discount. This module only turns a
 * requested discount into cents and splits it fairly across the lines.
 */

import { type Cents, MoneyError, applyBasisPoints, assertNonNegative, subtractCents } from "./money";

export type DiscountInput =
  | { readonly kind: "amount"; readonly amountCents: Cents }
  | { readonly kind: "percent"; readonly basisPoints: number };

/**
 * The cash value of a discount against a given subtotal.
 *
 * Clamped to the subtotal rather than throwing: a 100%-off staff comp is a real
 * scenario the cart math already supports, and a percentage that rounds a cent
 * over the line total should settle the line, not fail the sale.
 */
export function resolveDiscountCents(input: DiscountInput, subtotalCents: Cents): Cents {
  assertNonNegative(subtotalCents, "subtotalCents");
  if (input.kind === "amount") {
    assertNonNegative(input.amountCents, "amountCents");
    return Math.min(input.amountCents, subtotalCents);
  }
  if (!Number.isInteger(input.basisPoints) || input.basisPoints < 0 || input.basisPoints > 10_000) {
    throw new MoneyError(`basisPoints must be an integer between 0 and 10000, got ${input.basisPoints}`);
  }
  return Math.min(applyBasisPoints(subtotalCents, input.basisPoints), subtotalCents);
}

/**
 * Splits an order-level discount across lines in proportion to each line's
 * value, to the cent, summing to exactly `discountCents`.
 *
 * Proportional rather than even (`allocateCents`): an even split can hand a
 * R20 cap more discount than its own price when it shares a cart with a R500
 * gown, which would push that line negative. The largest-remainder pass is what
 * makes the parts reconcile exactly — money must not evaporate in rounding
 * (rule 3), and the server re-derives these same line totals.
 */
export function allocateDiscountAcrossLines(
  discountCents: Cents,
  lineGrossCents: readonly Cents[],
): readonly Cents[] {
  assertNonNegative(discountCents, "discountCents");
  const total = lineGrossCents.reduce((sum, value) => sum + value, 0);
  if (lineGrossCents.length === 0) return [];
  if (discountCents === 0 || total === 0) return lineGrossCents.map(() => 0);
  if (discountCents > total) {
    throw new MoneyError(`discountCents (${discountCents}) exceeds the lines' total (${total})`);
  }

  const exact = lineGrossCents.map((gross) => (gross * discountCents) / total);
  const floored = exact.map((value) => Math.floor(value));
  let remainder = discountCents - floored.reduce((sum, value) => sum + value, 0);

  // Hand the leftover cents to the lines with the largest fractional part —
  // the standard largest-remainder method, so the split is deterministic.
  const order = exact
    .map((value, index) => ({ index, fraction: value - Math.floor(value) }))
    .sort((a, b) => b.fraction - a.fraction);

  const result = [...floored];
  for (const { index } of order) {
    if (remainder <= 0) break;
    // Never take a line below zero, even when rounding wants to.
    if (result[index]! < lineGrossCents[index]!) {
      result[index] = result[index]! + 1;
      remainder -= 1;
    }
  }
  return result;
}

/** What's left to pay on a line once its share of the discount is taken off. */
export function netLineCents(grossCents: Cents, discountCents: Cents): Cents {
  return subtractCents(grossCents, discountCents);
}
