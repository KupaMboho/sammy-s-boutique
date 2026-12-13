import { describe, expect, it } from "vitest";
import { type LedgerMovement, averageCost, isNegativeStock, stockOnHand } from "./stock";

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
