import { describe, expect, it } from "vitest";
import { zarToUsdCents } from "./fx";
import { allocateByWeight } from "./money";
import { planPurchase } from "./purchase";

const line = (productId: string, packs: number, packSize: number, unitCost: number, loose = 0) => ({
  productId,
  packs,
  packSize,
  looseUnits: loose,
  unitCostZarCents: unitCost,
});

describe("planPurchase", () => {
  it("PLAN acceptance: 2 packs of 12 at R15 with R60 transport at 18.00", () => {
    // Goods 24 × R15.00 = R360.00; + R60.00 = R420.00; / 24 = R17.50; / 18.00 = $0.9722 → 97c
    const plan = planPurchase({
      zarPerUsdE4: 180_000,
      extraCostsZarCents: 6_000,
      lines: [line("primer", 2, 12, 1_500)],
    });
    expect(plan).toMatchObject({
      goodsTotalZarCents: 36_000,
      extraCostsZarCents: 6_000,
      landedTotalZarCents: 42_000,
      units: 24,
    });
    expect(plan.lines[0]).toMatchObject({
      units: 24,
      goodsZarCents: 36_000,
      allocatedExtraZarCents: 6_000,
      landedUnitCostUsdCents: 97,
    });
  });

  it("splits extra costs by value, to the cent", () => {
    // Goods: A R300.00 (20 loose × R15), B R100.00 (1 pack of 5 × R20).
    // R10.01 extra → 750.75 / 250.25 → 751 / 250 (the spare cent to the larger remainder)
    const plan = planPurchase({
      zarPerUsdE4: 182_500,
      extraCostsZarCents: 1_001,
      lines: [line("a", 0, 1, 1_500, 20), line("b", 1, 5, 2_000)],
    });
    expect(plan.lines.map((l) => l.allocatedExtraZarCents)).toEqual([751, 250]);
    // A: 30751 × 10000 / (20 × 182500) = 84.25 → 84
    expect(plan.lines[0]?.landedUnitCostUsdCents).toBe(84);
    // B: 10250 × 10000 / (5 × 182500) = 112.33 → 112
    expect(plan.lines[1]?.landedUnitCostUsdCents).toBe(112);
  });

  it("with no extras, landed cost is the converted unit cost", () => {
    const plan = planPurchase({
      zarPerUsdE4: 180_000,
      extraCostsZarCents: 0,
      lines: [line("x", 1, 24, 1_500)],
    });
    expect(plan.lines[0]?.landedUnitCostUsdCents).toBe(zarToUsdCents(1_500, 180_000));
  });

  it("transport can cost more than the goods, and free goods share it by units", () => {
    const dear = planPurchase({
      zarPerUsdE4: 180_000,
      extraCostsZarCents: 6_000,
      lines: [line("a", 0, 1, 1_000, 3)],
    });
    expect(dear.lines[0]?.allocatedExtraZarCents).toBe(6_000);
    const free = planPurchase({
      zarPerUsdE4: 180_000,
      extraCostsZarCents: 900,
      lines: [line("a", 0, 1, 0, 1), line("b", 0, 1, 0, 2)],
    });
    expect(free.lines.map((l) => l.allocatedExtraZarCents)).toEqual([300, 600]);
  });

  it("rejects empty, zero-unit and malformed lines", () => {
    const base = { zarPerUsdE4: 180_000, extraCostsZarCents: 0 };
    expect(() => planPurchase({ ...base, lines: [] })).toThrow(/at least one/);
    expect(() => planPurchase({ ...base, lines: [line("a", 0, 12, 100)] })).toThrow(/one unit/);
    expect(() => planPurchase({ ...base, lines: [line("a", 1, 0, 100)] })).toThrow(/Pack size/);
    expect(() => planPurchase({ ...base, lines: [line("a", 1.5, 12, 100)] })).toThrow();
    expect(() => planPurchase({ ...base, zarPerUsdE4: 0, lines: [line("a", 1, 1, 1)] })).toThrow();
  });
});

describe("allocateByWeight", () => {
  it("always sums exactly", () => {
    for (let amount = 0; amount < 500; amount += 13) {
      const parts = allocateByWeight(amount, [3, 0, 7, 11]);
      expect(parts.reduce((a, b) => a + b, 0)).toBe(amount);
      expect(parts[1]).toBe(0);
    }
    expect(allocateByWeight(100, [1, 1, 1])).toEqual([34, 33, 33]);
    expect(allocateByWeight(0, [0, 0])).toEqual([0, 0]);
    expect(() => allocateByWeight(5, [0, 0])).toThrow();
  });
});
