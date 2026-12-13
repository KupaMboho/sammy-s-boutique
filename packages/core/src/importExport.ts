/**
 * Writing the CSVs: blank templates, filled examples, and exports of live data.
 *
 * Everything here is generated from the same `ImportTemplate` the parser reads,
 * which is what stops a template and an importer drifting apart. The formatting
 * must be the exact inverse of the coercion in `csv.ts`, or the export → edit →
 * re-import round trip reports changes nobody made — and once staff see phantom
 * changes in a dry run they stop reading it, which defeats the point of having
 * one.
 */

import { type CellValue, formatBooleanCell, formatMoneyCell, serialiseCsv } from "./csv";
import type { EntityRecord } from "./importDiff";
import { type ColumnDef, type ImportTemplate, templateHeaders } from "./importTemplates";

/** Formats one value for its column. The inverse of `coerceCell`. */
export function formatColumn(column: ColumnDef, value: CellValue | undefined): string {
  const actual = value ?? null;
  if (actual === null) return "";
  switch (column.type) {
    case "money":
      return typeof actual === "number" ? formatMoneyCell(actual) : String(actual);
    case "boolean":
      return typeof actual === "boolean" ? formatBooleanCell(actual) : String(actual);
    case "date":
      // A timestamptz arrives as a full ISO string; only the date round-trips.
      return String(actual).slice(0, 10);
    default:
      return String(actual);
  }
}

/** Header row only — the blank template staff fill in from scratch. */
export function blankTemplateCsv(template: ImportTemplate): string {
  return serialiseCsv(templateHeaders(template), []);
}

/** Header plus the one worked example, so the expected shape is unambiguous. */
export function exampleCsv(template: ImportTemplate): string {
  return serialiseCsv(templateHeaders(template), [template.example]);
}

/** Live rows out to CSV, ready to edit and re-import. */
export function exportCsv(template: ImportTemplate, rows: readonly EntityRecord[]): string {
  const headers = templateHeaders(template);
  const formatted = rows.map((row) => {
    const out: Record<string, string> = {};
    for (const column of template.columns) {
      out[column.name] = formatColumn(column, row[column.name]);
    }
    return out;
  });
  return serialiseCsv(headers, formatted);
}

/**
 * The human-readable notes that head a template download.
 *
 * Returned separately rather than written as comment rows inside the CSV: a
 * leading `#` line is not CSV, and Excel would read it as a data row and shift
 * every column. The admin shows this above the download button instead.
 */
export function templateNotes(template: ImportTemplate): readonly string[] {
  const notes: string[] = [template.description];
  for (const column of template.columns) {
    if (column.readOnly === true) {
      notes.push(`${column.name} — read-only. Exported for reference, ignored on import.`);
    } else if (column.note !== undefined) {
      notes.push(`${column.name} — ${column.note}`);
    }
  }
  return notes;
}
