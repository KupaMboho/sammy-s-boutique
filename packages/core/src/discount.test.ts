import { describe, expect, it } from "vitest";
import { MoneyError } from "./money";
import { allocateDiscountAcrossLines, netLineCents, resolveDiscountCents } from "./discount";

describe("resolveDiscountCents", () => {
  it("takes a fixed amount at face value", () => {
    expect(resolveDiscountCents({ kind: "amount", amountCents: 5_000 }, 20_000)).toBe(5_000);
  });

  it("computes a percentage of the subtotal", () => {
    expect(resolveDiscountCents({ kind: "percent", basisPoints: 1_000 }, 20_000)).toBe(2_000);
  });

  it("clamps a fixed amount to the subtotal rather than going negative", () => {
    expect(resolveDiscountCents({ kind: "amount", amountCents: 30_000 }, 20_000)).toBe(20_000);
  });

  it("handles a 100% discount cleanly", () => {
    expect(resolveDiscountCents({ kind: "percent", basisPoints: 10_000 }, 20_000)).toBe(20_000);
  });

  it("rejects a nonsensical percentage rather than silently clamping it", () => {
    expect(() => resolveDiscountCents({ kind: "percent", basisPoints: 10_001 }, 20_000)).toThrow(MoneyError);
    expect(() => resolveDiscountCents({ kind: "percent", basisPoints: -1 }, 20_000)).toThrow(MoneyError);
  });
});

describe("allocateDiscountAcrossLines", () => {
  it("splits in proportion to line value", () => {
    expect(allocateDiscountAcrossLines(10_000, [30_000, 10_000])).toEqual([7_500, 2_500]);
  });

  it("always sums to exactly the discount, even when it doesn't divide evenly", () => {
    const parts = allocateDiscountAcrossLines(1_000, [3_333, 3_333, 3_334]);
    expect(parts.reduce((sum, value) => sum + value, 0)).toBe(1_000);
  });

  it("never allocates a line more discount than the line is worth", () => {
    // The classic even-split failure: a cheap line beside an expensive one.
    const lines = [50_000, 2_000];
    const parts = allocateDiscountAcrossLines(40_000, lines);
    expect(parts.reduce((sum, value) => sum + value, 0)).toBe(40_000);
    parts.forEach((part, index) => expect(part).toBeLessThanOrEqual(lines[index]!));
  });

  it("returns zeros for a zero discount", () => {
    expect(allocateDiscountAcrossLines(0, [10_000, 5_000])).toEqual([0, 0]);
  });

  it("handles an empty cart", () => {
    expect(allocateDiscountAcrossLines(0, [])).toEqual([]);
  });

  it("refuses a discount larger than the cart", () => {
    expect(() => allocateDiscountAcrossLines(30_000, [10_000, 5_000])).toThrow(MoneyError);
  });

  it("allocates a full 100% discount exactly onto the lines", () => {
    expect(allocateDiscountAcrossLines(15_000, [10_000, 5_000])).toEqual([10_000, 5_000]);
  });
});

describe("netLineCents", () => {
  it("subtracts the allocated discount", () => {
    expect(netLineCents(10_000, 2_500)).toBe(7_500);
  });
});
