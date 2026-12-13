import { describe, expect, it } from "vitest";
import {
  MoneyError,
  addCents,
  allocateCents,
  applyBasisPoints,
  assertCents,
  formatCents,
  formatUsd,
  formatZar,
  multiplyCents,
  parseAmountToCents,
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
  it("multiplies a unit price by quantity", () => {
    expect(multiplyCents(25_000, 3)).toBe(75_000);
  });

  it("returns zero for a zero quantity rather than throwing", () => {
    expect(multiplyCents(25_000, 0)).toBe(0);
  });

  it("rejects a fractional quantity — products are sold as whole units", () => {
    expect(() => multiplyCents(25_000, 1.5)).toThrow(MoneyError);
  });
});

describe("formatUsd / formatZar", () => {
  it("formats USD with a dollar sign and two decimals", () => {
    expect(formatUsd(250)).toBe("$2.50");
    expect(formatUsd(0)).toBe("$0.00");
    expect(formatUsd(123_456)).toBe("$1,234.56");
    expect(formatUsd(-150)).toBe("-$1.50");
  });

  it("formats ZAR for supplier costs", () => {
    expect(formatZar(1_500).replace(/\s|\u00a0/g, " ")).toBe("R 15,00");
  });
});

describe("parseAmountToCents", () => {
  it("accepts plain and symbol-prefixed amounts", () => {
    expect(parseAmountToCents("2")).toBe(200);
    expect(parseAmountToCents("2.5")).toBe(250);
    expect(parseAmountToCents("2,50")).toBe(250);
    expect(parseAmountToCents("$2.50")).toBe(250);
    expect(parseAmountToCents("US$ 3")).toBe(300);
    expect(parseAmountToCents("R15")).toBe(1_500);
    expect(parseAmountToCents("-1.05")).toBe(-105);
  });

  it("rejects sub-cent precision and junk", () => {
    expect(() => parseAmountToCents("2.505")).toThrow(MoneyError);
    expect(() => parseAmountToCents("abc")).toThrow(MoneyError);
    expect(() => parseAmountToCents("")).toThrow(MoneyError);
    expect(() => parseAmountToCents("1.2.3")).toThrow(MoneyError);
  });

  it("round-trips through formatUsd", () => {
    for (const cents of [0, 1, 99, 100, 250, 123_456]) {
      expect(parseAmountToCents(formatUsd(cents).replace(/,/g, ""))).toBe(cents);
    }
  });
});

describe("formatCents", () => {
  it("formats for form fields and round-trips", () => {
    expect(formatCents(250)).toBe("2.50");
    expect(formatCents(5)).toBe("0.05");
    expect(formatCents(123456)).toBe("1234.56");
    expect(formatCents(-150)).toBe("-1.50");
    for (const c of [0, 1, 99, 100, 101, 999_999])
      expect(parseAmountToCents(formatCents(c))).toBe(c);
  });
});
