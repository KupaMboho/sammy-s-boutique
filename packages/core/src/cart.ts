/**
 * Cart totals: the sell screen's hot path. The UI shows these numbers; it never
 * works them out itself.
 *
 * Order of operations, per line:
 *   gross            = qty × unit price
 *   − multi-buy      (automatic, pricing.ts)
 *   − line discount  (on what is left after the multi-buy)
 *   − share of the cart discount (allocated by value, discount.ts)
 *   = line total
 *
 * Sale header columns:
 *   subtotal_cents       = Σ (gross − multi-buy)   — the price of the goods after deals
 *   line_discount_cents  = Σ line discounts
 *   cart_discount_cents  = the cart discount
 *   total_cents          = subtotal − line discounts − cart discount = Σ line totals
 *
 * Every line total includes its share of the cart discount, so refunding one line
 * returns exactly what the customer paid for it.
 */

import { type DiscountInput, allocateProportionally, resolveDiscountCents } from "./discount";
import type { Cents } from "./money";
import { type MultiBuyRule, priceWithMultiBuy } from "./pricing";

export interface CartLineInput {
  /** Caller's key for the line (usually the product id). */
  readonly key: string;
  readonly qty: number;
  readonly unitPriceCents: Cents;
  readonly multiBuy: MultiBuyRule | null;
  readonly lineDiscount: DiscountInput | null;
}

export interface PricedLine {
  readonly key: string;
  readonly qty: number;
  readonly unitPriceCents: Cents;
  readonly grossCents: Cents;
  readonly multibuyDiscountCents: Cents;
  readonly lineDiscountCents: Cents;
  readonly cartDiscountCents: Cents;
  /** What the customer pays for this line, cart discount included. */
  readonly lineTotalCents: Cents;
  /** Line amount before the cart discount (what the receipt shows on the line). */
  readonly displayCents: Cents;
}

export interface CartTotals {
  readonly lines: readonly PricedLine[];
  readonly itemCount: number;
  readonly grossCents: Cents;
  readonly multibuyDiscountCents: Cents;
  readonly subtotalCents: Cents;
  readonly lineDiscountCents: Cents;
  readonly cartDiscountCents: Cents;
  readonly totalCents: Cents;
}

export function computeCart(
  inputs: readonly CartLineInput[],
  cartDiscount: DiscountInput | null,
): CartTotals {
  const stage = inputs.map((input) => {
    const multi = priceWithMultiBuy(input.qty, input.unitPriceCents, input.multiBuy);
    const afterMulti = multi.grossCents - multi.multibuyDiscountCents;
    const lineDiscountCents = resolveDiscountCents(input.lineDiscount, afterMulti);
    return {
      input,
      grossCents: multi.grossCents,
      multibuyDiscountCents: multi.multibuyDiscountCents,
      afterMulti,
      lineDiscountCents,
      displayCents: afterMulti - lineDiscountCents,
    };
  });

  const beforeCart = stage.reduce((sum, line) => sum + line.displayCents, 0);
  const cartDiscountCents = resolveDiscountCents(cartDiscount, beforeCart);
  const shares = allocateProportionally(
    cartDiscountCents,
    stage.map((line) => line.displayCents),
  );

  const lines: PricedLine[] = stage.map((line, index) => ({
    key: line.input.key,
    qty: line.input.qty,
    unitPriceCents: line.input.unitPriceCents,
    grossCents: line.grossCents,
    multibuyDiscountCents: line.multibuyDiscountCents,
    lineDiscountCents: line.lineDiscountCents,
    cartDiscountCents: shares[index] ?? 0,
    displayCents: line.displayCents,
    lineTotalCents: line.displayCents - (shares[index] ?? 0),
  }));

  const sum = (pick: (line: PricedLine) => number) =>
    lines.reduce((total, line) => total + pick(line), 0);

  const grossCents = sum((l) => l.grossCents);
  const multibuyDiscountCents = sum((l) => l.multibuyDiscountCents);
  const lineDiscountCents = sum((l) => l.lineDiscountCents);
  const subtotalCents = grossCents - multibuyDiscountCents;
  return {
    lines,
    itemCount: sum((l) => l.qty),
    grossCents,
    multibuyDiscountCents,
    subtotalCents,
    lineDiscountCents,
    cartDiscountCents,
    totalCents: subtotalCents - lineDiscountCents - cartDiscountCents,
  };
}
