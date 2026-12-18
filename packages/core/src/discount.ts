/**
 * Discounts: an amount ("$1 off") or a percentage ("10% off"), on one line or on the
 * whole cart. Adapted from the EBC module of the same name.
 */

import { type Cents, MoneyError, applyBasisPoints, assertNonNegative } from "./money";

export type DiscountInput =
  | { readonly kind: "amount"; readonly amountCents: Cents }
  | { readonly kind: "percent"; readonly basisPoints: number };

/**
 * The cash value of a discount against an amount, clamped to that amount: "100%
 * off" is a gift, and a percentage that rounds a cent over must settle the line,
 * not fail the sale.
 */
export function resolveDiscountCents(input: DiscountInput | null, baseCents: Cents): Cents {
  assertNonNegative(baseCents, "baseCents");
  if (!input) return 0;
  if (input.kind === "amount") {
    assertNonNegative(input.amountCents, "amountCents");
    return Math.min(input.amountCents, baseCents);
  }
  if (!Number.isInteger(input.basisPoints) || input.basisPoints < 0 || input.basisPoints > 10_000) {
    throw new MoneyError(`basisPoints must be 0–10000, got ${input.basisPoints}`);
  }
  return Math.min(applyBasisPoints(baseCents, input.basisPoints), baseCents);
}

/**
 * Splits a cart discount across lines in proportion to each line's value, to the
 * cent, summing to exactly `discountCents` (largest-remainder method). Proportional
 * so a cheap line never gets more discount than its own price, and so a later
 * refund of one line returns that line's fair share of the discount.
 */
export function allocateProportionally(
  discountCents: Cents,
  lineCents: readonly Cents[],
): readonly Cents[] {
  assertNonNegative(discountCents, "discountCents");
  const total = lineCents.reduce((sum, value) => sum + value, 0);
  if (lineCents.length === 0) return [];
  if (discountCents === 0 || total === 0) return lineCents.map(() => 0);
  if (discountCents > total) {
    throw new MoneyError(`discount (${discountCents}) exceeds the lines' total (${total})`);
  }

  const floored = lineCents.map((value) => Math.floor((value * discountCents) / total));
  let remainder = discountCents - floored.reduce((sum, value) => sum + value, 0);
  // Integer remainders (value × discount mod total) rank the fractions exactly,
  // with no floating-point comparison; ties go to the earlier line.
  const order = lineCents
    .map((value, index) => ({ index, rem: (value * discountCents) % total }))
    .sort((a, b) => b.rem - a.rem || a.index - b.index);

  const result = [...floored];
  for (const { index } of order) {
    if (remainder <= 0) break;
    if (result[index]! < lineCents[index]!) {
      result[index] = result[index]! + 1;
      remainder -= 1;
    }
  }
  return result;
}

/**
 * "10%" → 1000 basis points; "12.5" or "12,5" → 1250 (Android's decimal keypad
 * types a comma on some region settings). Null when not a valid 0–100 percentage.
 */
export function parsePercent(input: string): number | null {
  const trimmed = input.trim().replace(/%$/, "").trim().replace(",", ".");
  if (!/^\d{1,3}(\.\d{1,2})?$/.test(trimmed)) return null;
  const [whole = "0", fraction = ""] = trimmed.split(".");
  const bp = Number(whole) * 100 + Number(fraction.padEnd(2, "0"));
  return bp <= 10_000 ? bp : null;
}
