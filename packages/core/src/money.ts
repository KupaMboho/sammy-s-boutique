/**
 * Money is integer cents, always (CLAUDE.md rule 3). No float ever touches a currency
 * value; formatting happens only at the display edge, via `formatZar`.
 */

/** A monetary amount in whole South African cents. Never a float, never a rand value. */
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
 * Rounds half away from zero, which is the convention South African retail invoices
 * use — `Math.round` alone rounds half toward +Infinity and would bias negative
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

  return Array.from({ length: parts }, (_unused, index) =>
    sign * (base + (index < remainder ? 1 : 0)),
  );
}

const ZAR_FORMATTER = new Intl.NumberFormat("en-ZA", {
  style: "currency",
  currency: "ZAR",
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

/** Display edge only. Never feed the result of this back into a calculation. */
export function formatZar(amount: Cents): string {
  assertCents(amount);
  return ZAR_FORMATTER.format(amount / 100);
}

/** Parses user input ("250", "250.50", "R250,50") into cents. Rejects sub-cent precision. */
export function parseZarToCents(input: string): Cents {
  const cleaned = input.replace(/[R\s ]/g, "").replace(",", ".");
  if (!/^-?\d+(\.\d{1,2})?$/.test(cleaned)) {
    throw new MoneyError(`Cannot parse "${input}" as a ZAR amount`);
  }
  const [whole = "0", fraction = ""] = cleaned.split(".");
  const negative = whole.startsWith("-");
  const wholeCents = Math.abs(Number.parseInt(whole, 10)) * 100;
  const fractionCents = Number.parseInt(fraction.padEnd(2, "0"), 10);
  const total = wholeCents + fractionCents;
  return negative ? -total : total;
}
