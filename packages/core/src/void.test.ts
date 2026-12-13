import { describe, expect, it } from "vitest";
import { type VoidableLine, buildStockReversals, buildVoidLines, computeVoidTotals } from "./void";

function line(overrides: Partial<VoidableLine> = {}): VoidableLine {
  return { variantId: "variant-1", description: "Bachelor Gown, Size L", qty: 1, unitPriceCents: 25_000, ...overrides };
}

describe("buildVoidLines", () => {
  it("keeps the same qty and unit price as the original", () => {
    const [voidLine] = buildVoidLines([line({ qty: 2, unitPriceCents: 10_000 })]);
    expect(voidLine?.qty).toBe(2);
    expect(voidLine?.unitPriceCents).toBe(10_000);
  });

  it("discounts the full line value so it nets to zero", () => {
    const [voidLine] = buildVoidLines([line({ qty: 2, unitPriceCents: 10_000 })]);
    expect(voidLine?.discountCents).toBe(20_000);
  });

  it("marks the description as a void, keeping the original visible", () => {
    const [voidLine] = buildVoidLines([line({ description: "Bachelor Gown, Size L" })]);
    expect(voidLine?.description).toBe("Void — Bachelor Gown, Size L");
  });
});

describe("computeVoidTotals", () => {
  it("nets a single line to zero", () => {
    const totals = computeVoidTotals([line({ qty: 1, unitPriceCents: 25_000 })]);
    expect(totals.totalCents).toBe(0);
    expect(totals.subtotalCents).toBe(25_000);
    expect(totals.discountCents).toBe(25_000);
  });

  it("nets a multi-line sale to zero", () => {
    const totals = computeVoidTotals([
      line({ variantId: "v1", qty: 1, unitPriceCents: 25_000 }),
      line({ variantId: "v2", qty: 3, unitPriceCents: 5_000 }),
    ]);
    expect(totals.totalCents).toBe(0);
    expect(totals.lines).toHaveLength(2);
  });

  it("never produces a negative amount anywhere, even per line", () => {
    const totals = computeVoidTotals([line({ qty: 2, unitPriceCents: 12_345 })]);
    for (const voidLine of totals.lines) {
      expect(voidLine.unitPriceCents).toBeGreaterThanOrEqual(0);
      expect(voidLine.discountCents).toBeGreaterThanOrEqual(0);
      expect(voidLine.lineTotalCents).toBe(0);
    }
  });
});

describe("buildStockReversals", () => {
  it("returns a positive qty_delta per line, mirroring the original sale", () => {
    const reversals = buildStockReversals([line({ variantId: "v1", qty: 2 }), line({ variantId: "v2", qty: 1 })]);
    expect(reversals).toEqual([
      { variantId: "v1", qtyDelta: 2 },
      { variantId: "v2", qtyDelta: 1 },
    ]);
  });
});
