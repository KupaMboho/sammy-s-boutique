/**
 * ZAR ↔ USD conversion (rule 5). Sammy sells in USD and buys from a South African
 * supplier in ZAR, so every purchase cost crosses this boundary exactly once, at the
 * rate recorded on the purchase.
 *
 * The rate is stored as an integer, never a float: `zarPerUsdE4` is "rand per one US
 * dollar" × 10 000. 18.00 → 180 000; 18.2575 → 182 575. Four decimals is more
 * precision than any rate Sammy will be quoted, and keeps every conversion in exact
 * integer arithmetic.
 */

import { type Cents, MoneyError, assertCents } from "./money";

/** ZAR per 1 USD, × 10 000. Always a positive integer. */
export type RateE4 = number;

export const RATE_SCALE = 10_000;

/** Placeholder until Sammy sets her real rate in Settings (OPEN_QUESTIONS.md). */
export const DEFAULT_ZAR_PER_USD_E4: RateE4 = 180_000;

export function assertRate(rate: number): asserts rate is RateE4 {
  if (!Number.isSafeInteger(rate) || rate <= 0) {
    throw new MoneyError(`exchange rate must be a positive integer (× ${RATE_SCALE}), got ${rate}`);
  }
}

/**
 * Integer division rounding half away from zero. Both conversions use it, so a
 * refund (negative) converts to exactly the negative of the matching purchase.
 */
function divideRounded(numerator: number, denominator: number): number {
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

/** R15.00 at 18.00 → $0.83 (1500 × 10000 / 180000 = 83.33… → 83). */
export function zarToUsdCents(zarCents: Cents, zarPerUsdE4: RateE4): Cents {
  assertCents(zarCents, "ZAR amount");
  assertRate(zarPerUsdE4);
  return divideRounded(zarCents * RATE_SCALE, zarPerUsdE4);
}

/** $1.00 at 18.00 → R18.00. Used to show Sammy the rand equivalent of a price. */
export function usdToZarCents(usdCents: Cents, zarPerUsdE4: RateE4): Cents {
  assertCents(usdCents, "USD amount");
  assertRate(zarPerUsdE4);
  return divideRounded(usdCents * zarPerUsdE4, RATE_SCALE);
}

/** Parses "18", "18.5", "18,25" or "18.2575" into a RateE4. Rejects zero, negatives and >4 decimals. */
export function parseRate(input: string): RateE4 {
  const cleaned = input.trim().replace(",", ".");
  if (!/^\d+(\.\d{1,4})?$/.test(cleaned)) {
    throw new MoneyError(`"${input}" is not an exchange rate — write it like 18.25`);
  }
  const [whole = "0", fraction = ""] = cleaned.split(".");
  const rate =
    Number.parseInt(whole, 10) * RATE_SCALE + Number.parseInt(fraction.padEnd(4, "0"), 10);
  assertRate(rate);
  return rate;
}

/** 182500 → "18.25"; 180000 → "18.00"; 182575 → "18.2575". Display edge only. */
export function formatRate(rate: RateE4): string {
  assertRate(rate);
  const whole = Math.floor(rate / RATE_SCALE);
  const fraction = String(rate % RATE_SCALE)
    .padStart(4, "0")
    .replace(/0{1,2}$/, "");
  return `${whole}.${fraction.length < 2 ? fraction.padEnd(2, "0") : fraction}`;
}
