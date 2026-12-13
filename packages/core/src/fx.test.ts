import { describe, expect, it } from "vitest";
import { DEFAULT_ZAR_PER_USD_E4, formatRate, parseRate, usdToZarCents, zarToUsdCents } from "./fx";
import { MoneyError } from "./money";

describe("zarToUsdCents", () => {
  it("converts at the placeholder rate of 18.00", () => {
    expect(zarToUsdCents(1_800, DEFAULT_ZAR_PER_USD_E4)).toBe(100); // R18 = $1
    expect(zarToUsdCents(1_500, DEFAULT_ZAR_PER_USD_E4)).toBe(83); // 83.33 → 83
    expect(zarToUsdCents(5_000, DEFAULT_ZAR_PER_USD_E4)).toBe(278); // 277.78 → 278
  });

  it("rounds exactly-half away from zero", () => {
    // R0.09 at 18.00 = 0.5 US cents → 1
    expect(zarToUsdCents(9, DEFAULT_ZAR_PER_USD_E4)).toBe(1);
    expect(zarToUsdCents(-9, DEFAULT_ZAR_PER_USD_E4)).toBe(-1);
  });

  it("is symmetric for negatives (purchase voids)", () => {
    expect(zarToUsdCents(-1_500, 182_575)).toBe(-zarToUsdCents(1_500, 182_575));
  });

  it("returns 0 for 0 and never -0", () => {
    expect(Object.is(zarToUsdCents(0, 180_000), 0)).toBe(true);
    expect(Object.is(zarToUsdCents(-1, 180_000), 0)).toBe(true);
  });

  it("rejects floats and bad rates", () => {
    expect(() => zarToUsdCents(15.5, 180_000)).toThrow(MoneyError);
    expect(() => zarToUsdCents(1_500, 0)).toThrow(MoneyError);
    expect(() => zarToUsdCents(1_500, 18.5)).toThrow(MoneyError);
  });
});

describe("usdToZarCents", () => {
  it("converts and rounds", () => {
    expect(usdToZarCents(100, 180_000)).toBe(1_800);
    expect(usdToZarCents(1, 182_575)).toBe(18); // 18.2575 → 18
    expect(usdToZarCents(3, 182_500)).toBe(55); // 54.75 → 55
  });
});

describe("parseRate / formatRate", () => {
  it("parses up to four decimals", () => {
    expect(parseRate("18")).toBe(180_000);
    expect(parseRate("18.5")).toBe(185_000);
    expect(parseRate("18,25")).toBe(182_500);
    expect(parseRate(" 18.2575 ")).toBe(182_575);
  });

  it("rejects zero, negatives, junk and too many decimals", () => {
    for (const bad of ["0", "0.0000", "-18", "abc", "", "18.25751"]) {
      expect(() => parseRate(bad)).toThrow(MoneyError);
    }
  });

  it("formats with at least two decimals and round-trips", () => {
    expect(formatRate(180_000)).toBe("18.00");
    expect(formatRate(185_000)).toBe("18.50");
    expect(formatRate(182_575)).toBe("18.2575");
    expect(formatRate(182_570)).toBe("18.257");
    for (const rate of [180_000, 185_000, 182_575, 182_570, 1]) {
      expect(parseRate(formatRate(rate))).toBe(rate);
    }
  });
});
