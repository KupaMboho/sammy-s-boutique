import { describe, expect, it } from "vitest";
import {
  type LedgerMovement,
  adjustmentDelta,
  averageCost,
  isLowStock,
  isNegativeStock,
  lowStockLevel,
  stockOnHand,
  suggestedPacks,
} from "./stock";

let seq = 0;
const mv = (
  type: LedgerMovement["type"],
  qty: number,
  unitCostUsdCents: number | null = null,
  occurredAt?: string,
): LedgerMovement => {
  seq += 1;
  return {
    id: `m${String(seq).padStart(3, "0")}`,
    occurredAt: occurredAt ?? `2026-12-01T00:00:${String(seq).padStart(2, "0")}.000Z`,
    qty,
    type,
    unitCostUsdCents,
  };
};

describe("stockOnHand", () => {
  it("is the sum of movements", () => {
    expect(stockOnHand([])).toBe(0);
    expect(
      stockOnHand([mv("opening", 10, 50), mv("sale", -3), mv("refund", 1), mv("void", 2)]),
    ).toBe(10);
    expect(isNegativeStock(stockOnHand([mv("opening", 1, 50), mv("sale", -2)]))).toBe(true);
  });
});

describe("averageCost", () => {
  it("is null until something brings a cost", () => {
    expect(averageCost([])).toBe(null);
    expect(averageCost([mv("adjust_count", 5)])).toBe(null);
  });

  it("opening stock sets the cost", () => {
    expect(averageCost([mv("opening", 12, 33)])).toBe(33);
  });

  it("weights two receipts by units", () => {
    // 10 @ $0.50 + 5 @ $0.80 = $9.00 / 15 = $0.60
    expect(averageCost([mv("opening", 10, 50), mv("purchase", 5, 80)])).toBe(60);
  });

  it("sales move at average and do not change it", () => {
    // 10 @ 50 = 500; sell 4 → 6 left worth 300; buy 6 @ 70 = 420 → 720 / 12 = 60
    expect(averageCost([mv("opening", 10, 50), mv("sale", -4), mv("purchase", 6, 70)])).toBe(60);
  });

  it("refunds and voids return at average", () => {
    // 10 @ 50; sell 5 (value 250); refund 2 at 50 (value 350, 7 units); buy 3 @ 80 → 590 / 10 = 59
    expect(
      averageCost([mv("opening", 10, 50), mv("sale", -5), mv("refund", 2), mv("purchase", 3, 80)]),
    ).toBe(59);
  });

  it("rounds half away from zero on the running average", () => {
    // 3 @ 33 + 1 @ 34 = 133 / 4 = 33.25 → 33;  2 @ 33 + 1 @ 34 = 100 / 3 = 33.33 → 33
    expect(averageCost([mv("opening", 3, 33), mv("purchase", 1, 34)])).toBe(33);
    // 1 @ 33 + 1 @ 34 = 67 / 2 = 33.5 → 34
    expect(averageCost([mv("opening", 1, 33), mv("purchase", 1, 34)])).toBe(34);
  });

  it("resets to the new cost after selling out or overselling", () => {
    expect(averageCost([mv("opening", 2, 50), mv("sale", -2), mv("purchase", 4, 90)])).toBe(90);
    // Oversold by 1 offline, then 5 arrive: 4 on hand at the new cost.
    expect(averageCost([mv("opening", 2, 50), mv("sale", -3), mv("purchase", 5, 90)])).toBe(90);
  });

  it("gives the same answer whatever order rows arrived in", () => {
    const rows = [
      mv("opening", 10, 50, "2026-12-01T08:00:00.000Z"),
      mv("sale", -4, null, "2026-12-02T08:00:00.000Z"),
      mv("purchase", 6, 70, "2026-12-03T08:00:00.000Z"),
    ];
    expect(averageCost([...rows].reverse())).toBe(averageCost(rows));
    expect(averageCost(rows)).toBe(60);
  });
});

describe("Phase 2: ledger across every movement type", () => {
  it("derives on-hand from every type, signed", () => {
    const rows = [
      mv("opening", 10, 50),
      mv("purchase", 24, 97),
      mv("sale", -5),
      mv("refund", 1),
      mv("void", 2),
      mv("adjust_count", -1),
      mv("damaged", -1),
      mv("expired", -1),
      mv("personal_use", -1),
      mv("layby_reserve", -2),
      mv("layby_release", 2),
      mv("purchase_void", -4, 97),
    ];
    // 10 + 24 − 5 + 1 + 2 − 1 − 1 − 1 − 1 − 2 + 2 − 4 = 24
    expect(stockOnHand(rows)).toBe(24);
  });

  it("averages several receipts with sales in between", () => {
    // 12 @ 33 = 396; sell 8 → 4 left, 132; buy 24 @ 97 = 2328 → 2460 / 28 = 87.86 → 88;
    // sell 10 → 18 left, value 2460 − round(2460×10/28 = 878.57 → 879) = 1581;
    // buy 6 @ 110 = 660 → 2241 / 24 = 93.375 → 93
    const rows = [
      mv("opening", 12, 33),
      mv("sale", -8),
      mv("purchase", 24, 97),
      mv("sale", -10),
      mv("purchase", 6, 110),
    ];
    expect(averageCost(rows.slice(0, 3))).toBe(88);
    expect(averageCost(rows)).toBe(93);
  });

  it("voiding a purchase takes its own cost back out of the average", () => {
    // 10 @ 50 + 10 @ 90 = 1400 / 20 = 70; void the second → 500 / 10 = 50
    expect(
      averageCost([mv("opening", 10, 50), mv("purchase", 10, 90), mv("purchase_void", -10, 90)]),
    ).toBe(50);
  });

  it("adjustments and losses never move the average", () => {
    expect(
      averageCost([
        mv("opening", 10, 50),
        mv("damaged", -2),
        mv("adjust_count", 3),
        mv("personal_use", -1),
      ]),
    ).toBe(50);
  });
});

describe("adjustments, low stock and restock", () => {
  it("a recount moves the difference; losses take units out", () => {
    expect(adjustmentDelta("adjust_count", 7, 5)).toBe(-2);
    expect(adjustmentDelta("adjust_count", -2, 3)).toBe(5);
    expect(adjustmentDelta("adjust_count", 4, 4)).toBe(0);
    expect(adjustmentDelta("damaged", 7, 2)).toBe(-2);
    expect(() => adjustmentDelta("expired", 7, 0)).toThrow();
    expect(() => adjustmentDelta("damaged", 7, 1.5)).toThrow();
  });

  it("uses the product's level, else the shop default", () => {
    expect(lowStockLevel(null, 3)).toBe(3);
    expect(lowStockLevel(0, 3)).toBe(0);
    expect(isLowStock(3, 3)).toBe(true);
    expect(isLowStock(4, 3)).toBe(false);
  });

  it("suggests the fewest packs that lift stock past the level", () => {
    expect(suggestedPacks(0, 3, 12)).toBe(1); // need 4 → 1 pack
    expect(suggestedPacks(3, 3, 1)).toBe(1); // need 1
    expect(suggestedPacks(-5, 10, 12)).toBe(2); // need 16 → 2 packs
    expect(suggestedPacks(2, 24, 12)).toBe(2); // need 23 → 2 packs
    expect(() => suggestedPacks(0, 3, 0)).toThrow();
  });
});
