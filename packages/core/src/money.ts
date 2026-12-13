/**
 * Money is integer cents, always (CLAUDE.md rule 3). No float ever touches a currency
 * value; formatting happens only at the display edge, via `formatUsd` / `formatZar`.
 */

/**
 * A monetary amount in whole cents of one currency (USD cents for sales, ZAR cents for
 * supplier costs). Never a float. Column names say which currency (`*_usd_cents`,
 * `*_zar_cents`); the type does not, so keep them apart at the boundary.
 */
export type Cents = number;

export class MoneyError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "MoneyError";
  }
}

/** Guards the invariant at every boundary where a number claims to be cents. */
export function assertCents(value: number, label = "amount"): asserts value is Cents {
  if (!Number.isFinite(value)) {
    throw new MoneyError(`${label} must be a finite number, got ${value}`);
  }
  if (!Number.isInteger(value)) {
    throw new MoneyError(`${label} must be whole cents, got ${value}`);
  }
  if (!Number.isSafeInteger(value)) {
    throw new MoneyError(`${label} exceeds safe integer range: ${value}`);
  }
}

export function assertNonNegative(value: Cents, label = "amount"): void {
  assertCents(value, label);
  if (value < 0) {
    throw new MoneyError(`${label} must not be negative, got ${value}`);
  }
}

export function addCents(...amounts: readonly Cents[]): Cents {
  let total = 0;
  for (const amount of amounts) {
    assertCents(amount);
    total += amount;
  }
  assertCents(total, "sum");
  return total;
}

export function subtractCents(a: Cents, b: Cents): Cents {
  assertCents(a);
  assertCents(b);
  return a - b;
}

export function multiplyCents(amount: Cents, quantity: number): Cents {
  assertCents(amount);
  if (!Number.isInteger(quantity) || quantity < 0) {
    throw new MoneyError(`quantity must be a non-negative integer, got ${quantity}`);
  }
  const result = amount * quantity;
  assertCents(result, "product");
  return result;
}

/**
 * Applies a basis-point rate (1500 bp = 15%) to a cents amount.
 *
 * Rounds half away from zero, the usual retail invoice convention — `Math.round` alone rounds half toward +Infinity and would bias negative
 * amounts (refund and void lines) by one cent in the customer's disfavour.
 */
export function applyBasisPoints(amount: Cents, basisPoints: number): Cents {
  assertCents(amount);
  if (!Number.isInteger(basisPoints) || basisPoints < 0) {
    throw new MoneyError(`basisPoints must be a non-negative integer, got ${basisPoints}`);
  }
  const scaled = (amount * basisPoints) / 10_000;
  const rounded = scaled < 0 ? -Math.round(-scaled) : Math.round(scaled);
  assertCents(rounded, "basis-point result");
  return rounded;
}

/**
 * Splits an amount into `parts` as evenly as possible, distributing the remainder one
 * cent at a time so the parts always sum back to the original. Used wherever a total
 * is apportioned across lines — a naive divide-and-round loses or invents cents.
 */
export function allocateCents(amount: Cents, parts: number): Cents[] {
  assertCents(amount);
  if (!Number.isInteger(parts) || parts <= 0) {
    throw new MoneyError(`parts must be a positive integer, got ${parts}`);
  }
  const sign = amount < 0 ? -1 : 1;
  const magnitude = Math.abs(amount);
  const base = Math.floor(magnitude / parts);
  const remainder = magnitude - base * parts;

  return Array.from(
    { length: parts },
    (_unused, index) => sign * (base + (index < remainder ? 1 : 0)),
  );
}

/**
 * Integer division rounding half away from zero. Used by FX conversion, average cost and
 * refund apportioning, so a negative amount rounds to exactly the negative of the
 * matching positive one.
 */
export function divideRounded(numerator: number, denominator: number): number {
  if (!Number.isSafeInteger(numerator)) {
    throw new MoneyError(`conversion overflow: ${numerator} is beyond safe integer range`);
  }
  const sign = numerator < 0 ? -1 : 1;
  const magnitude = Math.abs(numerator);
  const quotient = Math.floor(magnitude / denominator);
  const remainder = magnitude - quotient * denominator;
  const rounded = remainder * 2 >= denominator ? quotient + 1 : quotient;
  return sign * rounded === 0 ? 0 : sign * rounded;
}

const USD_FORMATTER = new Intl.NumberFormat("en-US", {
  style: "currency",
  currency: "USD",
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

const ZAR_FORMATTER = new Intl.NumberFormat("en-ZA", {
  style: "currency",
  currency: "ZAR",
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

/** "$12.50". Display edge only. Never feed the result of this back into a calculation. */
export function formatUsd(amount: Cents): string {
  assertCents(amount);
  return USD_FORMATTER.format(amount / 100);
}

/** "R 12,50". Display edge only (supplier costs). */
export function formatZar(amount: Cents): string {
  assertCents(amount);
  return ZAR_FORMATTER.format(amount / 100);
}

/** "12.50" with no symbol or grouping: what a form field starts from. Round-trips with parseAmountToCents. */
export function formatCents(amount: Cents): string {
  assertCents(amount);
  const sign = amount < 0 ? "-" : "";
  const abs = Math.abs(amount);
  return `${sign}${Math.floor(abs / 100)}.${String(abs % 100).padStart(2, "0")}`;
}

/**
 * Parses typed input ("2", "2.5", "2,50", "$2.50", "R15", "US$ 3") into cents.
 * Currency symbols are ignored, so the caller decides which currency the result is.
 * Rejects sub-cent precision and anything that is not a plain amount.
 */
export function parseAmountToCents(input: string): Cents {
  const cleaned = input.replace(/US\$|[$R\s\u00a0]/g, "").replace(",", ".");
  if (!/^-?\d+(\.\d{1,2})?$/.test(cleaned)) {
    throw new MoneyError(`Cannot parse "${input}" as an amount`);
  }
  const [whole = "0", fraction = ""] = cleaned.split(".");
  const negative = whole.startsWith("-");
  const wholeCents = Math.abs(Number.parseInt(whole, 10)) * 100;
  const fractionCents = Number.parseInt(fraction.padEnd(2, "0"), 10);
  const total = wholeCents + fractionCents;
  assertCents(total, "parsed amount");
  return negative ? -total : total;
}
