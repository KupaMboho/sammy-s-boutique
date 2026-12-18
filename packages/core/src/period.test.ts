import { afterEach, describe, expect, it, vi } from "vitest";
import {
  PeriodError,
  addDays,
  calendarMonth,
  datesInPeriod,
  daysBetween,
  formatMonth,
  formatPeriod,
  harareDate,
  inPeriod,
  makePeriod,
  periodFor,
  utcWindow,
} from "./period";

describe("harareDate", () => {
  it("uses Harare time (UTC+2), not the UTC date", () => {
    expect(harareDate("2026-11-30T22:30:00.000Z")).toBe("2026-12-01");
    expect(harareDate("2026-12-05T21:59:59.999Z")).toBe("2026-12-05");
    expect(harareDate("2026-12-05T22:00:00.000Z")).toBe("2026-12-06");
  });

  describe("on a phone whose Intl behaves differently", () => {
    afterEach(() => {
      vi.restoreAllMocks();
    });
    const cases: [string, string][] = [
      ["2026-11-30T22:30:00.000Z", "2026-12-01"],
      ["2026-12-05T21:59:59.999Z", "2026-12-05"],
      ["2026-12-31T22:00:00.000Z", "2027-01-01"],
    ];

    it("falls back to UTC+2 when formatToParts is missing", () => {
      vi.spyOn(Intl.DateTimeFormat.prototype, "formatToParts").mockImplementation(() => {
        throw new TypeError("formatToParts is not a function");
      });
      for (const [iso, date] of cases) expect(harareDate(iso)).toBe(date);
    });

    it("falls back when the parts are not plain digits", () => {
      vi.spyOn(Intl.DateTimeFormat.prototype, "formatToParts").mockReturnValue([
        { type: "month", value: "Dec" },
        { type: "literal", value: " " },
        { type: "day", value: "1" },
      ]);
      for (const [iso, date] of cases) expect(harareDate(iso)).toBe(date);
    });

    it("ignores the formatted string's order (en-CA as 12/18/2026)", () => {
      // format is a getter on the prototype that returns a bound function.
      const proto = Intl.DateTimeFormat.prototype as unknown as { format: unknown };
      vi.spyOn(proto, "format", "get").mockReturnValue(() => "12/01/2026");
      expect(harareDate("2026-11-30T22:30:00.000Z")).toBe("2026-12-01");
    });
  });

  it("rejects a value that is not a timestamp", () => {
    expect(() => harareDate("not a date")).toThrow(PeriodError);
  });
});

describe("periodFor", () => {
  it("today", () => {
    expect(periodFor("today", "2026-12-13")).toEqual({ from: "2026-12-13", to: "2026-12-13" });
  });
  it("week runs Monday to today", () => {
    // 13 Dec 2026 is a Sunday
    expect(periodFor("week", "2026-12-13")).toEqual({ from: "2026-12-07", to: "2026-12-13" });
    expect(periodFor("week", "2026-12-07")).toEqual({ from: "2026-12-07", to: "2026-12-07" });
  });
  it("month runs from the 1st to today", () => {
    expect(periodFor("month", "2026-12-13")).toEqual({ from: "2026-12-01", to: "2026-12-13" });
  });
});

describe("calendarMonth", () => {
  it("handles month lengths and leap years", () => {
    expect(calendarMonth("2026-12-13")).toEqual({ from: "2026-12-01", to: "2026-12-31" });
    expect(calendarMonth("2028-02-10")).toEqual({ from: "2028-02-01", to: "2028-02-29" });
    expect(calendarMonth("2027-02-10")).toEqual({ from: "2027-02-01", to: "2027-02-28" });
  });
});

describe("makePeriod", () => {
  it("accepts a valid range", () => {
    expect(makePeriod("2026-12-01", "2026-12-05")).toEqual({
      from: "2026-12-01",
      to: "2026-12-05",
    });
  });
  it("rejects bad dates, reversed ranges and over a year", () => {
    expect(() => makePeriod("2026-02-30", "2026-03-01")).toThrow(PeriodError);
    expect(() => makePeriod("2026-12-05", "2026-12-01")).toThrow(PeriodError);
    expect(() => makePeriod("2025-01-01", "2026-12-31")).toThrow(PeriodError);
  });
});

describe("date arithmetic", () => {
  it("adds days and counts between dates across months", () => {
    expect(addDays("2026-12-31", 1)).toBe("2027-01-01");
    expect(addDays("2026-03-01", -1)).toBe("2026-02-28");
    expect(daysBetween("2026-10-15", "2026-12-31")).toBe(77);
  });
  it("lists every date in a period", () => {
    expect(datesInPeriod({ from: "2026-12-30", to: "2027-01-02" })).toEqual([
      "2026-12-30",
      "2026-12-31",
      "2027-01-01",
      "2027-01-02",
    ]);
  });
  it("inPeriod and the UTC window agree at the edges", () => {
    const p = { from: "2026-12-01", to: "2026-12-31" };
    const w = utcWindow(p);
    for (const iso of ["2026-11-30T22:30:00.000Z", "2026-12-31T21:59:00.000Z"]) {
      expect(inPeriod(iso, p)).toBe(true);
      expect(iso >= w.fromIso && iso < w.toIso).toBe(true);
    }
    expect(inPeriod("2026-12-31T22:30:00.000Z", p)).toBe(false);
  });
});

describe("labels", () => {
  it("formats months and periods", () => {
    expect(formatMonth("2026-12-01")).toBe("December 2026");
    expect(formatPeriod({ from: "2026-12-01", to: "2026-12-13" })).toBe("1 Dec – 13 Dec 2026");
    expect(formatPeriod({ from: "2026-12-13", to: "2026-12-13" })).toBe("13 Dec 2026");
  });
});
