import { describe, expect, it } from "vitest";
import {
  type CartLineInput,
  applyFlatHireDeposit,
  computeCartTotals,
  computeCashChange,
  quickCashOptions,
  validateTender,
} from "./cart";

function line(overrides: Partial<CartLineInput> = {}): CartLineInput {
  return {
    variantId: "variant-1",
    description: "Bachelor Gown, Size L",
    qty: 1,
    unitPriceCents: 25_000,
    discountCents: 0,
    taxRateBp: 0,
    ...overrides,
  };
}

describe("computeCartTotals", () => {
  it("totals a single line with no tax (VAT currently off, B2)", () => {
    const result = computeCartTotals([line()]);
    expect(result.subtotalCents).toBe(25_000);
    expect(result.taxCents).toBe(0);
    expect(result.totalCents).toBe(25_000);
  });

  it("multiplies unit price by quantity", () => {
    const result = computeCartTotals([line({ qty: 3, unitPriceCents: 10_000 })]);
    expect(result.subtotalCents).toBe(30_000);
  });

  it("sums multiple lines", () => {
    const result = computeCartTotals([
      line({ variantId: "v1", unitPriceCents: 25_000 }),
      line({ variantId: "v2", unitPriceCents: 5_000 }),
    ]);
    expect(result.subtotalCents).toBe(30_000);
    expect(result.lines).toHaveLength(2);
  });

  it("applies VAT when a rate is configured", () => {
    const result = computeCartTotals([line({ unitPriceCents: 10_000, taxRateBp: 1_500 })]);
    expect(result.taxCents).toBe(1_500);
    expect(result.totalCents).toBe(11_500);
  });

  it("computes tax on the discounted amount, not the gross", () => {
    const result = computeCartTotals([line({ unitPriceCents: 10_000, discountCents: 10_000, taxRateBp: 1_500 })]);
    expect(result.taxCents).toBe(0);
    expect(result.totalCents).toBe(0);
  });

  it("handles a 100% discount cleanly (zero-value line)", () => {
    const result = computeCartTotals([line({ unitPriceCents: 25_000, discountCents: 25_000 })]);
    expect(result.totalCents).toBe(0);
    expect(result.lines[0]?.lineTotalCents).toBe(0);
  });

  it("rejects a discount larger than the line total", () => {
    expect(() => computeCartTotals([line({ unitPriceCents: 10_000, discountCents: 10_001 })])).toThrow(
      RangeError,
    );
  });

  it("rejects a zero or negative quantity", () => {
    expect(() => computeCartTotals([line({ qty: 0 })])).toThrow(RangeError);
    expect(() => computeCartTotals([line({ qty: -1 })])).toThrow(RangeError);
  });

  it("returns zeroed totals for an empty cart", () => {
    const result = computeCartTotals([]);
    expect(result.subtotalCents).toBe(0);
    expect(result.totalCents).toBe(0);
    expect(result.lines).toEqual([]);
  });

  it("rounds cent-boundary tax half away from zero", () => {
    // 1 cent at 50bp (0.5%) rounds to nothing either way at this scale; use a case
    // that actually lands on a half-cent: R0.01 at 50% = 0.5c -> rounds to 1c.
    const result = computeCartTotals([line({ unitPriceCents: 1, taxRateBp: 5_000 })]);
    expect(result.taxCents).toBe(1);
  });

  it("a hire line's deposit is excluded from subtotal/tax but rolled into total", () => {
    const result = computeCartTotals([
      line({ kind: "hire", unitPriceCents: 15_000, depositCentsPerUnit: 25_000, qty: 2 }),
    ]);
    expect(result.subtotalCents).toBe(30_000); // 2 * 15_000 hire fee, no deposit
    expect(result.depositTotalCents).toBe(50_000); // 2 * 25_000
    expect(result.totalCents).toBe(80_000); // 30_000 + 50_000
    expect(result.lines[0]?.depositCents).toBe(50_000);
  });

  it("a plain sale line contributes nothing to depositTotalCents", () => {
    const result = computeCartTotals([line()]);
    expect(result.depositTotalCents).toBe(0);
    expect(result.lines[0]?.depositCents).toBe(0);
  });

  it("a hire line with no deposit configured contributes zero deposit, not an error", () => {
    const result = computeCartTotals([line({ kind: "hire", unitPriceCents: 15_000 })]);
    expect(result.depositTotalCents).toBe(0);
    expect(result.totalCents).toBe(15_000);
  });

  it("mixes sale and hire lines in one cart", () => {
    const result = computeCartTotals([
      line({ variantId: "v1", kind: "sale", unitPriceCents: 20_000 }),
      line({ variantId: "v2", kind: "hire", unitPriceCents: 15_000, depositCentsPerUnit: 25_000 }),
    ]);
    expect(result.subtotalCents).toBe(35_000);
    expect(result.depositTotalCents).toBe(25_000);
    expect(result.totalCents).toBe(60_000);
  });

  it("sums each line's own nominal deposit across 2+ distinct hire items — this is not what's charged (see applyFlatHireDeposit), just each item's collateral figure", () => {
    const result = computeCartTotals([
      line({ variantId: "gown", kind: "hire", unitPriceCents: 15_000, depositCentsPerUnit: 25_000 }),
      line({ variantId: "cap", kind: "hire", unitPriceCents: 5_000, depositCentsPerUnit: 15_000 }),
    ]);
    expect(result.depositTotalCents).toBe(40_000); // 25_000 + 15_000, still just a sum
  });
});

describe("applyFlatHireDeposit", () => {
  it("replaces the summed per-line deposit with one flat amount in the grand total", () => {
    const totals = computeCartTotals([
      line({ variantId: "gown", kind: "hire", unitPriceCents: 15_000, depositCentsPerUnit: 25_000 }),
      line({ variantId: "cap", kind: "hire", unitPriceCents: 5_000, depositCentsPerUnit: 15_000 }),
    ]);
    // Sum-of-lines total would be 20_000 (fees) + 40_000 (summed deposit) = 60_000.
    const result = applyFlatHireDeposit(totals, 25_000);
    expect(result.depositCents).toBe(25_000);
    expect(result.totalCents).toBe(45_000); // 20_000 fees + one flat 25_000 deposit
  });

  it("is a no-op on the fee portion for a cart with no hire lines", () => {
    const totals = computeCartTotals([line({ kind: "sale", unitPriceCents: 20_000 })]);
    const result = applyFlatHireDeposit(totals, 0);
    expect(result.depositCents).toBe(0);
    expect(result.totalCents).toBe(20_000);
  });
});

describe("validateTender", () => {
  it("accepts an exact single cash payment", () => {
    const result = validateTender(25_000, [{ method: "cash", amountCents: 25_000 }]);
    expect(result).toEqual({ kind: "ok", changeCents: 0 });
  });

  it("flags underpayment with the exact shortfall", () => {
    const result = validateTender(25_000, [{ method: "cash", amountCents: 20_000 }]);
    expect(result).toEqual({ kind: "underpaid", shortfallCents: 5_000 });
  });

  it("flags overpayment with the exact excess", () => {
    const result = validateTender(25_000, [{ method: "cash", amountCents: 30_000 }]);
    expect(result).toEqual({ kind: "overpaid", excessCents: 5_000 });
  });

  it("sums a split payment across methods — not a special case, just multiple rows", () => {
    const result = validateTender(25_000, [
      { method: "cash", amountCents: 10_000 },
      { method: "card", amountCents: 15_000 },
    ]);
    expect(result).toEqual({ kind: "ok", changeCents: 0 });
  });

  it("treats an empty payment list as fully underpaid", () => {
    const result = validateTender(25_000, []);
    expect(result).toEqual({ kind: "underpaid", shortfallCents: 25_000 });
  });
});

describe("computeCashChange", () => {
  it("computes change owed above the cash amount due", () => {
    expect(computeCashChange(18_000, 20_000)).toBe(2_000);
  });

  it("is zero on exact tender", () => {
    expect(computeCashChange(18_000, 18_000)).toBe(0);
  });

  it("rejects tendering less than the amount due", () => {
    expect(() => computeCashChange(18_000, 10_000)).toThrow(RangeError);
  });
});

describe("quickCashOptions", () => {
  it("always includes the exact amount first", () => {
    expect(quickCashOptions(18_000)[0]).toBe(18_000);
  });

  it("offers round-ups to the next R50/R100/R200 note", () => {
    expect(quickCashOptions(18_000)).toEqual([18_000, 20_000, 20_000, 20_000].filter((v, i, a) => a.indexOf(v) === i));
  });

  it("omits a round-up that equals the exact amount", () => {
    // R100 exactly: rounding up to the next R100 note would just repeat R100.
    const options = quickCashOptions(10_000);
    expect(options.filter((amount) => amount === 10_000)).toHaveLength(1);
  });

  it("handles a zero total", () => {
    expect(quickCashOptions(0)).toEqual([0]);
  });
});
