import { describe, expect, it } from "vitest";
import {
  MoneyError,
  addCents,
  allocateCents,
  applyBasisPoints,
  assertCents,
  formatZar,
  multiplyCents,
  parseZarToCents,
} from "./money";

describe("assertCents", () => {
  it("rejects a float, which is how currency bugs enter a system", () => {
    expect(() => assertCents(250.5)).toThrow(MoneyError);
  });

  it("rejects NaN and Infinity", () => {
    expect(() => assertCents(Number.NaN)).toThrow(MoneyError);
    expect(() => assertCents(Number.POSITIVE_INFINITY)).toThrow(MoneyError);
  });

  it("accepts zero and negatives (refund and void lines are negative)", () => {
    expect(() => assertCents(0)).not.toThrow();
    expect(() => assertCents(-25_000)).not.toThrow();
  });
});

describe("applyBasisPoints", () => {
  it("computes 15% VAT on R250.00", () => {
    expect(applyBasisPoints(25_000, 1_500)).toBe(3_750);
  });

  it("returns zero when the rate is zero (EBC is not VAT registered — B2)", () => {
    expect(applyBasisPoints(25_000, 0)).toBe(0);
  });

  it("rounds half away from zero at the cent boundary, in both directions", () => {
    // 1 cent at 50% is exactly half a cent.
    expect(applyBasisPoints(1, 5_000)).toBe(1);
    expect(applyBasisPoints(-1, 5_000)).toBe(-1);
  });

  it("never returns a fractional cent", () => {
    for (let amount = 0; amount < 500; amount += 7) {
      expect(Number.isInteger(applyBasisPoints(amount, 1_500))).toBe(true);
    }
  });
});

describe("allocateCents", () => {
  it("distributes a remainder so the parts always sum back to the original", () => {
    const parts = allocateCents(10_000, 3);
    expect(parts).toEqual([3_334, 3_333, 3_333]);
    expect(addCents(...parts)).toBe(10_000);
  });

  it("handles an exact division", () => {
    expect(allocateCents(9_000, 3)).toEqual([3_000, 3_000, 3_000]);
  });

  it("preserves the sum for negative amounts (refund apportionment)", () => {
    const parts = allocateCents(-10_000, 3);
    expect(addCents(...parts)).toBe(-10_000);
  });

  it("survives a single part and rejects zero parts", () => {
    expect(allocateCents(7, 1)).toEqual([7]);
    expect(() => allocateCents(7, 0)).toThrow(MoneyError);
  });
});

describe("multiplyCents", () => {
  it("multiplies a hire price by quantity", () => {
    expect(multiplyCents(25_000, 3)).toBe(75_000);
  });

  it("returns zero for a zero quantity rather than throwing", () => {
    expect(multiplyCents(25_000, 0)).toBe(0);
  });

  it("rejects a fractional quantity — gowns are whole items", () => {
    expect(() => multiplyCents(25_000, 1.5)).toThrow(MoneyError);
  });
});

describe("formatZar", () => {
  it("formats in en-ZA with two decimals", () => {
    // en-ZA uses a non-breaking space as the group separator; normalise before comparing.
    expect(formatZar(25_000).replace(/ | /g, " ")).toBe("R 250,00");
  });

  it("formats zero and negatives", () => {
    expect(formatZar(0).replace(/ | /g, " ")).toBe("R 0,00");
    expect(formatZar(-25_000)).toContain("250,00");
  });
});

describe("parseZarToCents", () => {
  it("parses plain, decimal, comma-decimal and prefixed input", () => {
    expect(parseZarToCents("250")).toBe(25_000);
    expect(parseZarToCents("250.50")).toBe(25_050);
    expect(parseZarToCents("250,50")).toBe(25_050);
    expect(parseZarToCents("R250.50")).toBe(25_050);
  });

  it("pads a single decimal place", () => {
    expect(parseZarToCents("250.5")).toBe(25_050);
  });

  it("rejects sub-cent precision and junk", () => {
    expect(() => parseZarToCents("250.505")).toThrow(MoneyError);
    expect(() => parseZarToCents("abc")).toThrow(MoneyError);
    expect(() => parseZarToCents("")).toThrow(MoneyError);
  });

  it("round-trips through formatZar", () => {
    for (const cents of [0, 1, 99, 25_000, 123_456]) {
      expect(parseZarToCents(formatZar(cents).replace(/[R  \s]/g, ""))).toBe(cents);
    }
  });
});
