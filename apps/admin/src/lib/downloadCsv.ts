import Papa from "papaparse";
import { csvSafeRows } from "@sammys/core";

/**
 * The one CSV export path for the portal — previously this function was copied
 * byte-for-byte into eight route files, so the formula-injection guard would
 * have had to be remembered eight times.
 *
 * Rows go through `csvSafeRows` on the way out: every export here carries free
 * text somebody typed (customer names, notes, void reasons, product names), and
 * a spreadsheet executes a cell that starts with `=`. See packages/core's csv.ts.
 */
export function downloadCsv(filename: string, rows: readonly Record<string, unknown>[]): void {
  const csv = Papa.unparse(csvSafeRows(rows));
  const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
  URL.revokeObjectURL(url);
}
