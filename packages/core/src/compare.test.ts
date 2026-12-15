import { describe, expect, it } from "vitest";
import { previousPeriod } from "./period";
import { changeBp, formatPercentBp, runningRevenue } from "./reports";

describe("previousPeriod", () => {
  it("compares today with yesterday and a week with the week before", () => {
    expect(previousPeriod({ from: "2026-12-15", to: "2026-12-15" })).toEqual({ from: "2026-12-14", to: "2026-12-14" });
    expect(previousPeriod({ from: "2026-12-14", to: "2026-12-16" })).toEqual({ from: "2026-12-11", to: "2026-12-13" });
  });

  it("compares a month so far with the same days of last month", () => {
    expect(previousPeriod({ from: "2026-12-01", to: "2026-12-15" })).toEqual({ from: "2026-11-01", to: "2026-11-15" });
  });

  it("compares a whole month with the whole month before, short months included", () => {
    expect(previousPeriod({ from: "2026-05-01", to: "2026-05-31" })).toEqual({ from: "2026-04-01", to: "2026-04-30" });
    expect(previousPeriod({ from: "2026-03-01", to: "2026-03-31" })).toEqual({ from: "2026-02-01", to: "2026-02-28" });
    expect(previousPeriod({ from: "2026-01-01", to: "2026-01-31" })).toEqual({ from: "2025-12-01", to: "2025-12-31" });
  });

  it("cuts at the end of a shorter previous month", () => {
    expect(previousPeriod({ from: "2026-03-01", to: "2026-03-30" })).toEqual({ from: "2026-02-01", to: "2026-02-28" });
  });
});

describe("changeBp", () => {
  it("gives the change in basis points, rounded half away from zero", () => {
    expect(changeBp(12_460, 10_000)).toBe(2460);
    expect(changeBp(7_500, 10_000)).toBe(-2500);
    expect(changeBp(2, 3)).toBe(-3333);
    expect(changeBp(1, 8)).toBe(-8750);
    expect(changeBp(100_001, 200_000)).toBe(-5000);
  });

  it("has nothing to compare with when the previous figure is zero", () => {
    expect(changeBp(500, 0)).toBeNull();
    expect(changeBp(0, 0)).toBeNull();
  });

  it("treats a smaller loss as an improvement", () => {
    expect(changeBp(-50, -100)).toBe(5000);
    expect(changeBp(-200, -100)).toBe(-10_000);
  });

  it("formats with formatPercentBp", () => {
    expect(formatPercentBp(changeBp(12_460, 10_000) ?? 0)).toBe("24.60%");
  });
});

describe("runningRevenue", () => {
  it("adds each day's revenue to the days before, refunds included", () => {
    expect(
      runningRevenue([
        { date: "2026-12-01", revenueCents: 500, profitCents: 0 },
        { date: "2026-12-02", revenueCents: 0, profitCents: 0 },
        { date: "2026-12-03", revenueCents: -200, profitCents: 0 },
        { date: "2026-12-04", revenueCents: 1250, profitCents: 0 },
      ]).map((d) => d.totalCents),
    ).toEqual([500, 500, 300, 1550]);
  });
});
