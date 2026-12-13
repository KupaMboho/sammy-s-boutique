/**
 * Receiving stock bought in rand (rule 2).
 *
 * Per line: units = packs × pack size + loose units; goods = units × unit cost (ZAR,
 * per unit, as invoiced). Extra costs (transport, duty) are split across lines in
 * proportion to their goods value, to the cent (discount.ts's largest remainder).
 *
 * Landed USD cost per unit = (goods + allocated extra) in ZAR, converted at the
 * purchase's own rate, divided by units, rounded once, half away from zero:
 *
 *   round((goods + extra) × 10 000 / (units × rate))
 *
 * Worked example (PLAN.md Phase 2 acceptance): 2 packs of 12 at R15.00 with R60.00
 * transport at 18.00 → goods R360.00, landed R420.00 for 24 units = R17.50 each =
 * $0.9722… → 97 cents.
 */

import { type RateE4, RATE_SCALE, assertRate } from "./fx";
import { type Cents, allocateByWeight, assertNonNegative, divideRounded } from "./money";

export interface PurchaseLineInput {
  readonly productId: string;
  readonly packs: number;
  readonly packSize: number;
  readonly looseUnits: number;
  /** ZAR cents per unit, as invoiced. */
  readonly unitCostZarCents: Cents;
}

export interface PlannedPurchaseLine extends PurchaseLineInput {
  readonly units: number;
  readonly goodsZarCents: Cents;
  readonly allocatedExtraZarCents: Cents;
  readonly landedUnitCostUsdCents: Cents;
}

export interface PurchasePlan {
  readonly lines: readonly PlannedPurchaseLine[];
  readonly goodsTotalZarCents: Cents;
  readonly extraCostsZarCents: Cents;
  readonly landedTotalZarCents: Cents;
  readonly units: number;
}

export class PurchaseError extends Error {
  override name = "PurchaseError";
}

function isCount(n: number, min: number): boolean {
  return Number.isInteger(n) && n >= min;
}

export function planPurchase(input: {
  readonly zarPerUsdE4: RateE4;
  readonly extraCostsZarCents: Cents;
  readonly lines: readonly PurchaseLineInput[];
}): PurchasePlan {
  assertRate(input.zarPerUsdE4);
  assertNonNegative(input.extraCostsZarCents, "extra costs");
  if (input.lines.length === 0) throw new PurchaseError("Add at least one product");

  const staged = input.lines.map((line) => {
    if (!isCount(line.packs, 0) || !isCount(line.looseUnits, 0)) {
      throw new PurchaseError("Packs and loose units must be whole numbers");
    }
    if (!isCount(line.packSize, 1)) throw new PurchaseError("Pack size must be 1 or more");
    assertNonNegative(line.unitCostZarCents, "unit cost");
    const units = line.packs * line.packSize + line.looseUnits;
    if (units <= 0) throw new PurchaseError("Each line needs at least one unit");
    return { line, units, goods: units * line.unitCostZarCents };
  });

  const goodsTotal = staged.reduce((s, l) => s + l.goods, 0);
  // Free goods (all R0) still share transport: split by units instead of value.
  const shares = allocateByWeight(
    input.extraCostsZarCents,
    staged.map((l) => (goodsTotal > 0 ? l.goods : l.units)),
  );

  const lines = staged.map(({ line, units, goods }, index) => {
    const extra = shares[index] ?? 0;
    return {
      ...line,
      units,
      goodsZarCents: goods,
      allocatedExtraZarCents: extra,
      landedUnitCostUsdCents: divideRounded(
        (goods + extra) * RATE_SCALE,
        units * input.zarPerUsdE4,
      ),
    };
  });

  return {
    lines,
    goodsTotalZarCents: goodsTotal,
    extraCostsZarCents: input.extraCostsZarCents,
    landedTotalZarCents: goodsTotal + input.extraCostsZarCents,
    units: lines.reduce((s, l) => s + l.units, 0),
  };
}
