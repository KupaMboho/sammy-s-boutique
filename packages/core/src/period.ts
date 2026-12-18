/**
 * Report periods as Harare business dates ("YYYY-MM-DD", inclusive).
 *
 * Timestamps are stored in UTC; a sale at 23:30 Harare time on the 5th is stored as
 * 21:30Z on the 5th, and one at 00:30 on the 1st is stored on the previous UTC day.
 * Every report decides "which day" through `harareDate`, never by slicing the ISO
 * string.
 */

export const BUSINESS_TIME_ZONE = "Africa/Harare";

const DATE_FORMAT = new Intl.DateTimeFormat("en-US", {
  timeZone: BUSINESS_TIME_ZONE,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  numberingSystem: "latn",
});

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const DAY_MS = 86_400_000;
/** Harare is UTC+2 all year (no daylight saving); the fallback only. */
const HARARE_OFFSET_MS = 2 * 60 * 60 * 1000;

export interface Period {
  /** First Harare date, inclusive. */
  readonly from: string;
  /** Last Harare date, inclusive. */
  readonly to: string;
}

export type PeriodKind = "today" | "week" | "month";

export class PeriodError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "PeriodError";
  }
}

/** The Harare calendar date of a UTC ISO timestamp. */
export function harareDate(iso: string): string {
  const at = new Date(iso);
  if (Number.isNaN(at.getTime())) throw new PeriodError(`Not a timestamp: ${iso}`);
  return fromParts(at) ?? new Date(at.getTime() + HARARE_OFFSET_MS).toISOString().slice(0, 10);
}

/**
 * Builds YYYY-MM-DD from the formatter's labelled parts, never from its formatted
 * string: the string's order and separators come from the phone's ICU data and
 * differ between Android versions (en-CA has given both 2026-12-18 and
 * 12/18/2026). If the engine lacks formatToParts or returns anything odd, the
 * caller falls back to the fixed UTC+2 offset.
 */
function fromParts(at: Date): string | null {
  try {
    const parts = DATE_FORMAT.formatToParts(at);
    const get = (type: Intl.DateTimeFormatPartTypes) =>
      parts.find((part) => part.type === type)?.value ?? "";
    const date = `${get("year")}-${get("month")}-${get("day")}`;
    return DATE_RE.test(date) ? date : null;
  } catch {
    return null;
  }
}

export function isIsoDate(value: string): boolean {
  if (!DATE_RE.test(value)) return false;
  const time = Date.parse(`${value}T00:00:00Z`);
  return !Number.isNaN(time) && new Date(time).toISOString().slice(0, 10) === value;
}

function toUtcMs(date: string): number {
  if (!isIsoDate(date)) throw new PeriodError(`Not a date: ${date}`);
  return Date.parse(`${date}T00:00:00Z`);
}

function fromUtcMs(ms: number): string {
  return new Date(ms).toISOString().slice(0, 10);
}

export function addDays(date: string, days: number): string {
  return fromUtcMs(toUtcMs(date) + days * DAY_MS);
}

/** Whole days from `from` to `to` (negative if `to` is earlier). */
export function daysBetween(from: string, to: string): number {
  return Math.round((toUtcMs(to) - toUtcMs(from)) / DAY_MS);
}

/**
 * Today; this week (Monday to today); this month (the 1st to today). Periods end
 * today rather than at the end of the week or month, so "this month" never shows
 * empty days still to come.
 */
export function periodFor(kind: PeriodKind, today: string): Period {
  toUtcMs(today);
  if (kind === "today") return { from: today, to: today };
  if (kind === "month") return { from: `${today.slice(0, 8)}01`, to: today };
  const weekday = new Date(toUtcMs(today)).getUTCDay(); // 0 = Sunday
  const sinceMonday = (weekday + 6) % 7;
  return { from: addDays(today, -sinceMonday), to: today };
}

/** The whole calendar month containing `date` (for the monthly report). */
export function calendarMonth(date: string): Period {
  const from = `${date.slice(0, 8)}01`;
  const nextMonth = new Date(toUtcMs(from));
  nextMonth.setUTCMonth(nextMonth.getUTCMonth() + 1);
  return { from, to: fromUtcMs(nextMonth.getTime() - DAY_MS) };
}

/**
 * The period to compare with ("vs last month"). A period that starts on the 1st
 * is compared with the same days of the month before (1–15 Dec with 1–15 Nov;
 * all of December with all of November), cut at that month's end. Any other
 * period is compared with the same number of days just before it (a week with
 * the week before, today with yesterday).
 */
export function previousPeriod(period: Period): Period {
  const length = daysBetween(period.from, period.to);
  if (period.from.endsWith("-01")) {
    const lastMonth = calendarMonth(addDays(period.from, -1));
    const to = addDays(lastMonth.from, length);
    return { from: lastMonth.from, to: to > lastMonth.to ? lastMonth.to : to };
  }
  return { from: addDays(period.from, -(length + 1)), to: addDays(period.from, -1) };
}

/** Validates a custom period. */
export function makePeriod(from: string, to: string): Period {
  if (!isIsoDate(from)) throw new PeriodError("Enter the start date as YYYY-MM-DD");
  if (!isIsoDate(to)) throw new PeriodError("Enter the end date as YYYY-MM-DD");
  if (from > to) throw new PeriodError("The start date is after the end date");
  if (daysBetween(from, to) > 366) throw new PeriodError("Choose a period of a year or less");
  return { from, to };
}

export function inPeriod(iso: string, period: Period): boolean {
  const date = harareDate(iso);
  return date >= period.from && date <= period.to;
}

export function datesInPeriod(period: Period): string[] {
  const out: string[] = [];
  for (let d = period.from; d <= period.to; d = addDays(d, 1)) out.push(d);
  return out;
}

/**
 * A UTC window that safely contains every timestamp in the period, for a coarse
 * SQL filter before `inPeriod` decides exactly. Harare is UTC+2 all year; the extra
 * day either side keeps the filter correct without relying on that.
 */
export function utcWindow(period: Period): { readonly fromIso: string; readonly toIso: string } {
  return {
    fromIso: `${addDays(period.from, -1)}T00:00:00.000Z`,
    toIso: `${addDays(period.to, 2)}T00:00:00.000Z`,
  };
}

const MONTH_LABEL = new Intl.DateTimeFormat("en-GB", {
  timeZone: "UTC",
  month: "long",
  year: "numeric",
});
const DAY_LABEL = new Intl.DateTimeFormat("en-GB", {
  timeZone: "UTC",
  day: "numeric",
  month: "short",
});

/** "December 2026" */
export function formatMonth(date: string): string {
  return MONTH_LABEL.format(new Date(toUtcMs(date)));
}

/** "5 Dec" */
export function formatDay(date: string): string {
  return DAY_LABEL.format(new Date(toUtcMs(date)));
}

/** "5 Dec" or "1 Dec – 13 Dec 2026" */
export function formatPeriod(period: Period): string {
  if (period.from === period.to) return `${formatDay(period.from)} ${period.from.slice(0, 4)}`;
  return `${formatDay(period.from)} – ${formatDay(period.to)} ${period.to.slice(0, 4)}`;
}
