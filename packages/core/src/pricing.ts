/**
 * Multi-buy pricing: "2 for $3.00". Applied automatically in the cart; Sammy never
 * has to remember the deal.
 *
 * Bundles are taken greedily and the leftover units sell at the single price:
 * 3 brushes at $2.00 with "2 for $3.00" = one bundle ($3.00) + one single ($2.00)
 * = $5.00. The saving is stored on the sale line as `multibuy_discount_cents`, so
 * the report can show what the deal cost her.
 */

import { type Cents, assertCents, assertNonNegative, multiplyCents } from "./money";

export interface MultiBuyRule {
  /** `price_rules.id`, snapshotted onto the sale line. */
  readonly id?: string | null;
  readonly qty: number;
  readonly priceUsdCents: Cents;
}

export interface MultiBuyPrice {
  /** qty × single price. */
  readonly grossCents: Cents;
  /** How much the deal takes off the gross. Never negative. */
  readonly multibuyDiscountCents: Cents;
  /** Number of complete bundles applied. */
  readonly bundles: number;
}

export function priceWithMultiBuy(
  qty: number,
  unitPriceCents: Cents,
  rule: MultiBuyRule | null,
): MultiBuyPrice {
  if (!Number.isInteger(qty) || qty <= 0) {
    throw new RangeError(`qty must be a positive integer, got ${qty}`);
  }
  assertCents(unitPriceCents, "unitPriceCents");
  assertNonNegative(unitPriceCents, "unitPriceCents");
  const grossCents = multiplyCents(unitPriceCents, qty);

  if (!rule || rule.qty < 2 || qty < rule.qty) {
    return { grossCents, multibuyDiscountCents: 0, bundles: 0 };
  }
  assertCents(rule.priceUsdCents, "rule.priceUsdCents");
  const bundles = Math.floor(qty / rule.qty);
  const singles = qty - bundles * rule.qty;
  const dealCents =
    multiplyCents(rule.priceUsdCents, bundles) + multiplyCents(unitPriceCents, singles);

  // A "deal" that costs more than singles is ignored rather than charged: the seed
  // importer rejects these, but a product edit could still create one.
  if (dealCents >= grossCents) return { grossCents, multibuyDiscountCents: 0, bundles: 0 };
  return { grossCents, multibuyDiscountCents: grossCents - dealCents, bundles };
}

/** A rule worth saving: 2 or more units, a positive price, and cheaper than singles. */
export function isValidMultiBuy(rule: MultiBuyRule, unitPriceCents: Cents | null): boolean {
  if (!Number.isInteger(rule.qty) || rule.qty < 2) return false;
  if (!Number.isInteger(rule.priceUsdCents) || rule.priceUsdCents <= 0) return false;
  if (unitPriceCents === null) return true;
  return rule.priceUsdCents < rule.qty * unitPriceCents;
}
