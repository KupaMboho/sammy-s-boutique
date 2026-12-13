import { formatZar } from "@sammys/core";

/**
 * A price in a table, where "no price set" and "free" must never look the same.
 *
 * This is the §7 non-negotiable of the catalogue restructure, and it is not
 * cosmetic. `null` means the price is not overridden here and falls through to
 * the next level; `0` means the customer pays nothing. Rendering both as a
 * blank cell — which is what every naive `{price && ...}` does, because 0 is
 * falsy — makes a genuine giveaway indistinguishable from a gap in the data,
 * and the only way to tell them apart is to read the database.
 *
 * So null gets a muted dash that says what it means on hover, and zero gets
 * R0.00 in the same emphasis as any other price.
 */
export function PriceCell({
  cents,
  fallsBackTo = "variant price",
  className = "",
}: {
  readonly cents: number | null | undefined;
  /** What a null falls through to, named in the tooltip. */
  readonly fallsBackTo?: string;
  readonly className?: string;
}) {
  if (cents === null || cents === undefined) {
    return (
      <span
        className={`text-muted-foreground ${className}`}
        title={`Not overridden — uses the ${fallsBackTo}`}
        aria-label={`Not set, uses the ${fallsBackTo}`}
      >
        —
      </span>
    );
  }

  return (
    <span className={`tabular-nums text-foreground ${className}`}>
      {formatZar(cents)}
      {cents === 0 && <span className="sr-only"> (a real price of zero, not an empty field)</span>}
    </span>
  );
}

/**
 * The same rule for an input: an empty box is null, "0" is zero.
 *
 * A controlled number input cannot express both with a `number | null` value —
 * `value={null}` and `value={0}` both want to render something different from
 * what React does by default — so the value is held as the raw string and
 * converted only on submit.
 */
export function priceInputValue(cents: number | null | undefined): string {
  if (cents === null || cents === undefined) return "";
  return (cents / 100).toFixed(2);
}

/**
 * Reads a price input back. Empty string is null — not 0 — which is the whole
 * point. Returns `undefined` when the text is not a price at all, so the caller
 * can show a field error rather than silently writing a wrong number.
 */
export function readPriceInput(raw: string): number | null | undefined {
  const trimmed = raw.trim();
  if (trimmed === "") return null;
  if (!/^\d+(\.\d{1,2})?$/.test(trimmed)) return undefined;
  const [whole = "0", fraction = ""] = trimmed.split(".");
  return Number.parseInt(whole, 10) * 100 + Number.parseInt(fraction.padEnd(2, "0"), 10);
}
