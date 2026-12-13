/**
 * Cash-up math for shift close (BRIEF §7.1, §1.1.1 — "core, not a nice-to-have").
 *
 * Blind count: the cashier counts the drawer and submits that figure *before*
 * seeing what the system expects — this module computes the expected figure, but
 * the UI must not reveal it until after the count is captured, or the blind-count
 * safeguard is just theatre.
 */

import { type Cents, addCents, assertNonNegative, subtractCents } from "./money";

export interface ShiftCashInputs {
  readonly openingFloatCents: Cents;
  /** Cash tender rows only — card/EFT never touch the physical drawer. */
  readonly cashSalesCents: Cents;
  /**
   * Cash taken against an order — a deposit, an instalment, a lay-buy payment.
   *
   * In the drawer and therefore expected, but kept apart from sales because it
   * is not one: the goods have not left, so the money is held, not earned
   * (CLAUDE.md — deposits are a liability, not revenue). Counting it as a sale
   * would balance the till by overstating the day's takings.
   *
   * Optional so every existing caller keeps working and reads as zero.
   */
  readonly cashOnAccountCents?: Cents;
  readonly cashRefundsCents: Cents;
  /** Pickups and payouts both remove cash from the drawer (BRIEF §7.1). */
  readonly cashPickupsCents: Cents;
  readonly cashPayoutsCents: Cents;
}

export function computeExpectedCash(inputs: ShiftCashInputs): Cents {
  assertNonNegative(inputs.openingFloatCents, "openingFloatCents");
  assertNonNegative(inputs.cashSalesCents, "cashSalesCents");
  assertNonNegative(inputs.cashRefundsCents, "cashRefundsCents");
  assertNonNegative(inputs.cashPickupsCents, "cashPickupsCents");
  assertNonNegative(inputs.cashPayoutsCents, "cashPayoutsCents");

  const onAccount = inputs.cashOnAccountCents ?? 0;
  assertNonNegative(onAccount, "cashOnAccountCents");

  const inflow = addCents(inputs.openingFloatCents, inputs.cashSalesCents, onAccount);
  const outflow = addCents(inputs.cashRefundsCents, inputs.cashPickupsCents, inputs.cashPayoutsCents);
  return subtractCents(inflow, outflow);
}

export interface ShiftVariance {
  readonly expectedCents: Cents;
  readonly countedCents: Cents;
  /** Positive = over (more cash than expected), negative = short. */
  readonly varianceCents: Cents;
}

export function computeShiftVariance(expectedCents: Cents, countedCents: Cents): ShiftVariance {
  assertNonNegative(countedCents, "countedCents");
  return { expectedCents, countedCents, varianceCents: subtractCents(countedCents, expectedCents) };
}

/**
 * Whether a shift close needs manager approval. BRIEF §5.3 names this as one of
 * the manager-PIN-gated actions but doesn't give a threshold — R20 is a
 * placeholder-shaped decision the client should set, so this defaults to "always
 * needs approval over zero variance" until a real threshold exists, rather than
 * guessing a rand amount (CLAUDE.md rule 2). Once `settings['shift.variance_threshold_cents']`
 * exists, pass it in; omitting it means "any variance at all requires approval."
 */
export function needsVarianceApproval(varianceCents: Cents, thresholdCents: Cents | null): boolean {
  if (varianceCents === 0) return false;
  if (thresholdCents === null) return true;
  return Math.abs(varianceCents) > thresholdCents;
}
