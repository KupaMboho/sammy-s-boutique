import { describe, expect, it } from "vitest";
import { computeExpectedCash, computeShiftVariance, needsVarianceApproval } from "./shift";

describe("computeExpectedCash", () => {
  it("adds the float and cash sales", () => {
    const expected = computeExpectedCash({
      openingFloatCents: 50_000,
      cashSalesCents: 100_000,
      cashRefundsCents: 0,
      cashPickupsCents: 0,
      cashPayoutsCents: 0,
    });
    expect(expected).toBe(150_000);
  });

  it("subtracts refunds, pickups and payouts", () => {
    const expected = computeExpectedCash({
      openingFloatCents: 50_000,
      cashSalesCents: 100_000,
      cashRefundsCents: 5_000,
      cashPickupsCents: 20_000,
      cashPayoutsCents: 3_000,
    });
    expect(expected).toBe(50_000 + 100_000 - 5_000 - 20_000 - 3_000);
  });

  it("is just the float on a shift with no activity", () => {
    const expected = computeExpectedCash({
      openingFloatCents: 50_000,
      cashSalesCents: 0,
      cashRefundsCents: 0,
      cashPickupsCents: 0,
      cashPayoutsCents: 0,
    });
    expect(expected).toBe(50_000);
  });
});

describe("computeShiftVariance", () => {
  it("is positive when the drawer has more than expected", () => {
    expect(computeShiftVariance(100_000, 100_500)).toEqual({
      expectedCents: 100_000,
      countedCents: 100_500,
      varianceCents: 500,
    });
  });

  it("is negative when the drawer is short", () => {
    expect(computeShiftVariance(100_000, 99_000).varianceCents).toBe(-1_000);
  });

  it("is zero on an exact count", () => {
    expect(computeShiftVariance(100_000, 100_000).varianceCents).toBe(0);
  });
});

describe("needsVarianceApproval", () => {
  it("never needs approval when there is no variance", () => {
    expect(needsVarianceApproval(0, 2_000)).toBe(false);
    expect(needsVarianceApproval(0, null)).toBe(false);
  });

  it("requires approval for any non-zero variance when no threshold is configured", () => {
    expect(needsVarianceApproval(1, null)).toBe(true);
    expect(needsVarianceApproval(-1, null)).toBe(true);
  });

  it("compares the absolute variance against a configured threshold", () => {
    expect(needsVarianceApproval(1_500, 2_000)).toBe(false);
    expect(needsVarianceApproval(-1_500, 2_000)).toBe(false);
    expect(needsVarianceApproval(2_500, 2_000)).toBe(true);
    expect(needsVarianceApproval(-2_500, 2_000)).toBe(true);
  });
});

describe("an exchange reconciles the drawer", () => {
  /**
   * An exchange is recorded as two transactions carrying their own full
   * amounts, while the cashier physically handles only the difference. The
   * drawer must still balance, or every exchange reads as a variance and the
   * shift cannot be closed without a manager.
   */
  // A float large enough to hand back a gown's value, which is the point of
  // holding one — R100 could not cover a R500 exchange.
  const openingFloatCents = 2_000_00;

  function drawer(cashSalesCents: number, cashRefundsCents: number) {
    return computeExpectedCash({
      openingFloatCents,
      cashSalesCents,
      cashRefundsCents,
      cashPickupsCents: 0,
      cashPayoutsCents: 0,
    });
  }

  it("nets to the difference when the customer is owed money", () => {
    // Returns a R1 300 cashmere gown, takes a R800 polyester: R500 goes out.
    const expected = drawer(800_00, 1_300_00);
    expect(expected).toBe(openingFloatCents - 500_00);
    expect(computeShiftVariance(expected, openingFloatCents - 500_00).varianceCents).toBe(0);
  });

  it("nets to the difference when the customer owes money", () => {
    // Returns a R800 gown, takes a R1 300 one: R500 comes in.
    const expected = drawer(1_300_00, 800_00);
    expect(expected).toBe(openingFloatCents + 500_00);
    expect(computeShiftVariance(expected, openingFloatCents + 500_00).varianceCents).toBe(0);
  });

  it("an even swap moves no cash at all", () => {
    const expected = drawer(800_00, 800_00);
    expect(expected).toBe(openingFloatCents);
    expect(computeShiftVariance(expected, openingFloatCents).varianceCents).toBe(0);
  });
});

describe("cash taken against an order", () => {
  const base = {
    openingFloatCents: 50_000,
    cashSalesCents: 120_000,
    cashRefundsCents: 0,
    cashPickupsCents: 0,
    cashPayoutsCents: 0,
  };

  it("is expected in the drawer", () => {
    // A customer paying R500 cash toward a lay-buy leaves R500 in the till.
    // Before this, the cash-up did not know, and the shift read R500 over —
    // a variance the cashier did not cause and could not explain.
    expect(computeExpectedCash({ ...base, cashOnAccountCents: 50_000 })).toBe(220_000);
  });

  it("is counted apart from sales, because it is not one", () => {
    // Same total in the drawer either way; the difference is what the day's
    // takings claim. The goods have not left, so the money is held, not earned.
    const asSale = computeExpectedCash({ ...base, cashSalesCents: 170_000 });
    const onAccount = computeExpectedCash({ ...base, cashOnAccountCents: 50_000 });
    expect(onAccount).toBe(asSale);
  });

  it("reads as nothing when omitted, so every existing till is unaffected", () => {
    expect(computeExpectedCash(base)).toBe(170_000);
  });

  it("refuses a negative amount, like every other cash input", () => {
    expect(() => computeExpectedCash({ ...base, cashOnAccountCents: -1 })).toThrow(/cashOnAccountCents/);
  });
});
