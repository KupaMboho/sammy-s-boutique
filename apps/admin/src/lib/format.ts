import { formatUsd } from "@sammys/core";

const dateTime = new Intl.DateTimeFormat("en-GB", {
  timeZone: "Africa/Harare",
  day: "numeric",
  month: "short",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
});

const dateOnly = new Intl.DateTimeFormat("en-GB", {
  timeZone: "Africa/Harare",
  day: "numeric",
  month: "short",
  year: "numeric",
});

/** A UTC instant shown in Harare time. */
export function showDateTime(iso: string | null): string {
  return iso ? dateTime.format(new Date(iso)) : "—";
}

/** A YYYY-MM-DD business date. */
export function showDate(date: string | null): string {
  return date ? dateOnly.format(new Date(`${date}T12:00:00Z`)) : "—";
}

export function usd(cents: number | null | undefined): string {
  return cents === null || cents === undefined ? "—" : formatUsd(cents);
}

/** Today in Harare as YYYY-MM-DD. */
export function todayInHarare(now = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Africa/Harare",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(now);
}

/** Saves text as a file in the browser (CSV exports). */
export function download(filename: string, text: string, type = "text/csv;charset=utf-8"): void {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}
