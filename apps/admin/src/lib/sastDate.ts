/**
 * Africa/Johannesburg is a fixed UTC+2 year-round (South Africa has no DST),
 * so every "which calendar day is this" question in the admin app can be
 * answered with a constant offset instead of a timezone library.
 */
const SAST_OFFSET_MS = 2 * 60 * 60 * 1000;

function sastMidnightUtcMs(date: Date): number {
  const shifted = new Date(date.getTime() + SAST_OFFSET_MS);
  return Date.UTC(shifted.getUTCFullYear(), shifted.getUTCMonth(), shifted.getUTCDate(), 0, 0, 0, 0) - SAST_OFFSET_MS;
}

/** YYYY-MM-DD for the given instant's Africa/Johannesburg calendar day. */
export function sastDateOnly(date: Date = new Date()): string {
  return new Date(date.getTime() + SAST_OFFSET_MS).toISOString().slice(0, 10);
}

/** UTC instant bounds `[start, end)` for a single Africa/Johannesburg calendar day. */
export function sastDayBounds(date: Date = new Date()): { startIso: string; endIso: string } {
  const startMs = sastMidnightUtcMs(date);
  return { startIso: new Date(startMs).toISOString(), endIso: new Date(startMs + 86_400_000).toISOString() };
}

/** UTC instant bounds `[start, end)` for an inclusive [fromDateStr, toDateStr] SAST range. */
export function sastRangeBounds(fromDateStr: string, toDateStr: string): { startIso: string; endIso: string } {
  const startMs = sastMidnightUtcMs(new Date(`${fromDateStr}T12:00:00Z`));
  const toStartMs = sastMidnightUtcMs(new Date(`${toDateStr}T12:00:00Z`));
  return { startIso: new Date(startMs).toISOString(), endIso: new Date(toStartMs + 86_400_000).toISOString() };
}

/** YYYY-MM-DD for the Monday starting this SAST week. */
export function startOfWeekSast(date: Date = new Date()): string {
  const shifted = new Date(date.getTime() + SAST_OFFSET_MS);
  const day = shifted.getUTCDay(); // 0=Sun..6=Sat
  shifted.setUTCDate(shifted.getUTCDate() - ((day + 6) % 7));
  return shifted.toISOString().slice(0, 10);
}

/** YYYY-MM-DD for the 1st of this SAST month. */
export function startOfMonthSast(date: Date = new Date()): string {
  const shifted = new Date(date.getTime() + SAST_OFFSET_MS);
  return `${shifted.getUTCFullYear()}-${String(shifted.getUTCMonth() + 1).padStart(2, "0")}-01`;
}

/** YYYY-MM-DD for 1 Jan of this SAST year. */
export function startOfYearSast(date: Date = new Date()): string {
  const shifted = new Date(date.getTime() + SAST_OFFSET_MS);
  return `${shifted.getUTCFullYear()}-01-01`;
}
