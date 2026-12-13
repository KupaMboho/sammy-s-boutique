/**
 * CSV parsing, serialising and cell coercion for the catalogue import/export.
 *
 * Hand-rolled rather than papaparse or csv-parse, and the reason is the one
 * thing this whole feature turns on: a spreadsheet's empty-string-versus-null
 * behaviour. Every CSV library has an opinion about it — some coerce "" to null,
 * some to 0, some to undefined, and most let a `dynamicTyping` flag turn "0"
 * into a falsy number that later reads as absent. In this system an empty cell
 * means "not overridden" and a `0` means a real price of zero, and confusing
 * them either gives away stock or charges for a freebie. That distinction is
 * not something to delegate to a library's default.
 *
 * The parser is RFC 4180: quoted fields, "" as an escaped quote, embedded commas
 * and newlines, CRLF or LF, optional BOM. That is a bounded amount of code with
 * no framework imports, which is what packages/core is for.
 */

import { type Cents, MoneyError, parseAmountToCents } from "./money";

/** One parsed row: header name to the raw, untrimmed cell text. */
export type CsvRow = Readonly<Record<string, string>>;

export interface ParsedCsv {
  readonly headers: readonly string[];
  readonly rows: readonly CsvRow[];
  /**
   * The 1-based line each row started on, so an error can name the line the
   * user sees in their spreadsheet. Not the row index — a quoted field may span
   * several lines, and pointing at the wrong one wastes their afternoon.
   */
  readonly lineNumbers: readonly number[];
}

export class CsvError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "CsvError";
  }
}

/** Splits CSV text into a grid of raw cells, honouring quotes. */
function tokenise(text: string): { cells: string[][]; lines: number[] } {
  // Strip a BOM: Excel writes one, and it would otherwise become part of the
  // first header name and stop that column matching anything.
  const input = text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;

  const cells: string[][] = [];
  const lines: number[] = [];
  let row: string[] = [];
  let field = "";
  let quoted = false;
  let line = 1;
  let rowStartLine = 1;
  let started = false;

  const endField = (): void => {
    row.push(field);
    field = "";
  };
  const endRow = (): void => {
    endField();
    cells.push(row);
    lines.push(rowStartLine);
    row = [];
    started = false;
  };

  for (let i = 0; i < input.length; i += 1) {
    const char = input[i]!;
    if (!started) {
      rowStartLine = line;
      started = true;
    }

    if (quoted) {
      if (char === '"') {
        if (input[i + 1] === '"') {
          field += '"';
          i += 1;
        } else {
          quoted = false;
        }
      } else {
        if (char === "\n") line += 1;
        field += char;
      }
      continue;
    }

    if (char === '"' && field === "") {
      quoted = true;
    } else if (char === ",") {
      endField();
    } else if (char === "\r") {
      // Consume CRLF as one terminator; a lone CR is treated the same way.
      if (input[i + 1] === "\n") i += 1;
      line += 1;
      endRow();
    } else if (char === "\n") {
      line += 1;
      endRow();
    } else {
      field += char;
    }
  }

  if (quoted) throw new CsvError("Unterminated quoted field — a quote was opened and never closed");
  if (started || field !== "" || row.length > 0) endRow();

  return { cells, lines };
}

/**
 * Parses a CSV into named rows.
 *
 * Blank lines are dropped rather than becoming rows of empty strings: a
 * spreadsheet saved with trailing newlines is normal, and reporting "row 41 is
 * missing every required column" for an empty line at the end is noise.
 */
export function parseCsv(text: string): ParsedCsv {
  const { cells, lines } = tokenise(text);
  const headerCells = cells[0];
  if (headerCells === undefined) throw new CsvError("The file is empty");

  const headers = headerCells.map((h) => h.trim());
  const seen = new Set<string>();
  for (const header of headers) {
    if (header === "") throw new CsvError("A column in the header row has no name");
    if (seen.has(header))
      throw new CsvError(`The column "${header}" appears twice in the header row`);
    seen.add(header);
  }

  const rows: CsvRow[] = [];
  const lineNumbers: number[] = [];

  for (let r = 1; r < cells.length; r += 1) {
    const cell = cells[r]!;
    const isBlank = cell.every((value) => value.trim() === "");
    if (isBlank) continue;

    if (cell.length !== headers.length) {
      throw new CsvError(
        `Line ${lines[r]} has ${cell.length} value${cell.length === 1 ? "" : "s"} but the header has ${headers.length} columns`,
      );
    }

    const row: Record<string, string> = {};
    headers.forEach((header, c) => {
      row[header] = cell[c] ?? "";
    });
    rows.push(row);
    lineNumbers.push(lines[r] ?? r + 1);
  }

  return { headers, rows, lineNumbers };
}

/** Quotes a cell only when it has to be, so a hand-edited file stays readable. */
function quoteCell(value: string): string {
  return /[",\r\n]/.test(value) ? `"${value.replace(/"/g, '""')}"` : value;
}

/**
 * Serialises rows back to CSV.
 *
 * CRLF line endings, because Excel on Windows is where these files are opened
 * and it is the RFC 4180 terminator.
 */
export function serialiseCsv(
  headers: readonly string[],
  rows: readonly Readonly<Record<string, string>>[],
): string {
  const lines = [headers.map(quoteCell).join(",")];
  for (const row of rows) {
    lines.push(headers.map((header) => quoteCell(row[header] ?? "")).join(","));
  }
  return `${lines.join("\r\n")}\r\n`;
}

// ---------------------------------------------------------------------------
// Cell coercion.
//
// Every coercion returns a result rather than throwing, because a bad cell must
// become a row error naming its column — not an exception that abandons the
// other 900 rows in the file.
// ---------------------------------------------------------------------------

export type CellValue = string | number | boolean | null;

export type CellResult<T> =
  { readonly ok: true; readonly value: T } | { readonly ok: false; readonly error: string };

const ok = <T>(value: T): CellResult<T> => ({ ok: true, value });
const fail = <T>(error: string): CellResult<T> => ({ ok: false, error });

/**
 * An amount to cents, with the null rule that this whole feature depends on.
 *
 * An empty cell is NULL — "not overridden". A literal `0` or `0.00` is a real
 * price of zero. There is no third state, and nothing here coerces one into the
 * other. Anything unparseable is rejected outright rather than being read as
 * zero, which is the failure that would quietly price a product at nothing.
 */
export function parseMoneyCell(raw: string): CellResult<Cents | null> {
  const trimmed = raw.trim();
  if (trimmed === "") return ok(null);
  try {
    const cents = parseAmountToCents(trimmed);
    if (cents < 0) return fail(`"${trimmed}" is negative — prices cannot be below zero`);
    return ok(cents);
  } catch (error) {
    if (error instanceof MoneyError) {
      return fail(`"${trimmed}" is not an amount — write it as 2.50`);
    }
    throw error;
  }
}

export function parseIntegerCell(raw: string): CellResult<number | null> {
  const trimmed = raw.trim();
  if (trimmed === "") return ok(null);
  if (!/^-?\d+$/.test(trimmed)) return fail(`"${trimmed}" is not a whole number`);
  const value = Number.parseInt(trimmed, 10);
  if (!Number.isSafeInteger(value)) return fail(`"${trimmed}" is too large`);
  return ok(value);
}

const TRUE_WORDS = new Set(["true", "yes", "y", "1"]);
const FALSE_WORDS = new Set(["false", "no", "n", "0"]);

/**
 * Accepts what spreadsheets actually emit for a tick box — TRUE/FALSE, yes/no,
 * 1/0 — in any case. An empty cell is null, which for a `not null default true`
 * column means "leave it as it is", not "set it false".
 */
export function parseBooleanCell(raw: string): CellResult<boolean | null> {
  const trimmed = raw.trim().toLowerCase();
  if (trimmed === "") return ok(null);
  if (TRUE_WORDS.has(trimmed)) return ok(true);
  if (FALSE_WORDS.has(trimmed)) return ok(false);
  return fail(`"${raw.trim()}" is not true or false — use TRUE, FALSE, yes or no`);
}

export function parseTextCell(raw: string): CellResult<string | null> {
  const trimmed = raw.trim();
  return ok(trimmed === "" ? null : trimmed);
}

export function parseEnumCell(raw: string, allowed: readonly string[]): CellResult<string | null> {
  const trimmed = raw.trim();
  if (trimmed === "") return ok(null);
  const match = allowed.find((value) => value.toLowerCase() === trimmed.toLowerCase());
  if (match === undefined) {
    return fail(`"${trimmed}" is not one of: ${allowed.join(", ")}`);
  }
  return ok(match);
}

/** ISO date, the only format that survives a spreadsheet round trip unambiguously. */
export function parseDateCell(raw: string): CellResult<string | null> {
  const trimmed = raw.trim();
  if (trimmed === "") return ok(null);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
    return fail(`"${trimmed}" is not a date — write it as 2026-09-02`);
  }
  const [y, m, d] = trimmed.split("-").map((part) => Number.parseInt(part, 10)) as [
    number,
    number,
    number,
  ];
  const date = new Date(Date.UTC(y, m - 1, d));
  if (date.getUTCFullYear() !== y || date.getUTCMonth() !== m - 1 || date.getUTCDate() !== d) {
    return fail(`"${trimmed}" is not a real date`);
  }
  return ok(trimmed);
}

// ---------------------------------------------------------------------------
// Formatting, for export. Must be the exact inverse of the parsers above, or
// the export → edit → re-import round trip shows spurious changes.
// ---------------------------------------------------------------------------

/** Cents to plain decimal rands. No R, no thousands separator — those are display. */
export function formatMoneyCell(cents: Cents | null): string {
  if (cents === null) return "";
  const negative = cents < 0;
  const magnitude = Math.abs(cents);
  const body = `${Math.floor(magnitude / 100)}.${String(magnitude % 100).padStart(2, "0")}`;
  return negative ? `-${body}` : body;
}

export function formatBooleanCell(value: boolean | null): string {
  return value === null ? "" : value ? "TRUE" : "FALSE";
}

export function formatCell(value: CellValue): string {
  if (value === null) return "";
  if (typeof value === "boolean") return formatBooleanCell(value);
  return String(value);
}

// ---------------------------------------------------------------------------
// Export-time safety.
//
// A spreadsheet is an interpreter. Excel, LibreOffice and Google Sheets all
// treat a cell beginning with `=`, `+`, `-` or `@` as a formula, so text that
// this system only ever stored can execute when someone opens the export —
// `=HYPERLINK("http://…"&A1,"Invoice")` sends a column somewhere on click, and
// older Excel's DDE (`=cmd|'/c …'!A1`) does worse.
//
// The path is short and ordinary: a customer gives a name at the counter, a
// cashier types it into `customers.full_name`, the owner exports Hires and
// opens it in Excel. Nothing in between treats that name as anything but text,
// which is exactly why it arrives intact.
// ---------------------------------------------------------------------------

/**
 * Characters that begin a formula in at least one major spreadsheet, plus the
 * leading whitespace forms used to slip past a naive first-character check.
 */
const FORMULA_START = /^[\t\r ]*[=+\-@]/;

/**
 * Makes one value safe to place in a CSV cell destined for a spreadsheet.
 *
 * Risky values gain a leading apostrophe, which every major spreadsheet reads
 * as "the rest is literal text" and strips on display. Deliberately not
 * stripping or rejecting the character: a note starting `+27` or a name that is
 * just `-` is legitimate data, and an export that silently alters what the shop
 * recorded is worse than one that shows an apostrophe in an edge case.
 *
 * Non-strings pass through untouched — numbers and dates are generated here,
 * never typed, and quoting them would break the columns people sort and sum.
 *
 * **Not applied by `serialiseCsv`.** That serialiser feeds the catalogue
 * export, whose whole purpose is to be edited and imported back; adding a
 * character there would write the apostrophe into the product name on the
 * round trip. This is for the report exports, which are read by people and
 * never re-imported.
 */
export function csvCell(value: unknown): unknown {
  if (typeof value !== "string") return value;
  return FORMULA_START.test(value) ? `'${value}` : value;
}

/** Applies `csvCell` to every value of every row, ready for a CSV writer. */
export function csvSafeRows<T extends Record<string, unknown>>(
  rows: readonly T[],
): Record<string, unknown>[] {
  return rows.map((row) =>
    Object.fromEntries(Object.entries(row).map(([key, value]) => [key, csvCell(value)])),
  );
}
