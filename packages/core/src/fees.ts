/**
 * Late, damage and loss fee calculation.
 *
 * CLAUDE.md rule 2: never invent a business rule. Damage tiers are not known
 * (OQ10), so `calculateDamageFee` returns an explicit `unconfigured` result rather
 * than a plausible default. The result type is a discriminated union precisely so
 * the UI cannot render a number without first handling that case.
 */

import { type Cents, addCents, applyBasisPoints, assertNonNegative, multiplyCents } from "./money";

/**
 * A snapshot of the hire policy that was in force when the hire was issued.
 *
 * Resolved from `hire_policies` by `effective_from <= hire.occurred_at`, never from
 * "the current policy" — raising the late fee must not rewrite what a past hire owed
 * (DECISIONS.md ADR-007).
 */
export interface HirePolicy {
  readonly id: string;
  readonly effectiveFrom: Date;
  readonly hirePeriodDays: number;
  readonly gracePeriodDays: number;
  readonly lateFeeCentsPerDay: Cents;
  readonly defaultDepositCents: Cents;
}

export type DamageBasis = "fixed_cents" | "pct_of_deposit" | "pct_of_replacement";

export interface DamageFeeTier {
  readonly id: string;
  readonly label: string;
  readonly condition: "damaged" | "lost";
  readonly basis: DamageBasis;
  readonly amountCents: Cents | null;
  readonly percentBp: number | null;
}

export type FeeResult =
  | { readonly kind: "ok"; readonly amountCents: Cents }
  | { readonly kind: "unconfigured"; readonly reason: string };

const MS_PER_DAY = 86_400_000;

/**
 * Whole days a return is late, after the grace period. Both dates are floored to
 * midnight in the store's timezone before comparison: a gown due Monday and returned
 * Monday evening is not a day late, and the device clock's time-of-day must not
 * decide whether a customer is charged R100.
 */
export function daysLate(
  dueDate: Date,
  returnedAt: Date,
  gracePeriodDays: number,
  timeZone = "Africa/Johannesburg",
): number {
  if (!Number.isInteger(gracePeriodDays) || gracePeriodDays < 0) {
    throw new RangeError(`gracePeriodDays must be a non-negative integer, got ${gracePeriodDays}`);
  }
  const due = startOfDayUtc(dueDate, timeZone);
  const returned = startOfDayUtc(returnedAt, timeZone);
  const raw = Math.floor((returned - due) / MS_PER_DAY);
  return Math.max(0, raw - gracePeriodDays);
}

function startOfDayUtc(date: Date, timeZone: string): number {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(date);
  return Date.parse(`${parts}T00:00:00Z`);
}

/**
 * Late fee for one hire line: R100 per item per day overdue by default (OQ11),
 * but always read from the policy in force, never hardcoded.
 */
export function calculateLateFee(
  policy: HirePolicy,
  dueDate: Date,
  returnedAt: Date,
  qtyLate: number,
): Cents {
  assertNonNegative(policy.lateFeeCentsPerDay, "lateFeeCentsPerDay");
  if (!Number.isInteger(qtyLate) || qtyLate < 0) {
    throw new RangeError(`qtyLate must be a non-negative integer, got ${qtyLate}`);
  }
  const late = daysLate(dueDate, returnedAt, policy.gracePeriodDays);
  if (late === 0 || qtyLate === 0) return 0;
  return multiplyCents(multiplyCents(policy.lateFeeCentsPerDay, late), qtyLate);
}

/**
 * Damage or loss fee for one returned unit.
 *
 * Returns `unconfigured` when no tier matches — the shop has not yet defined its
 * tiers (OQ10), and guessing a percentage here would silently corrupt every
 * settlement. The return flow must surface this state, not fall back to zero:
 * a zero fee is a business decision, not a safe default.
 */
export function calculateDamageFee(
  tiers: readonly DamageFeeTier[],
  condition: "damaged" | "lost",
  tierId: string | null,
  depositCentsPerUnit: Cents,
  replacementValueCents: Cents | null,
): FeeResult {
  const applicable = tiers.filter((tier) => tier.condition === condition);

  if (applicable.length === 0) {
    return {
      kind: "unconfigured",
      reason: `No ${condition} fee tier is configured. Set one in Settings → Hire policy.`,
    };
  }

  const tier = tierId ? applicable.find((candidate) => candidate.id === tierId) : undefined;
  if (!tier) {
    return {
      kind: "unconfigured",
      reason: `Select a ${condition} fee tier for this item.`,
    };
  }

  switch (tier.basis) {
    case "fixed_cents": {
      if (tier.amountCents === null) {
        return { kind: "unconfigured", reason: `Tier "${tier.label}" has no amount set.` };
      }
      return { kind: "ok", amountCents: tier.amountCents };
    }
    case "pct_of_deposit": {
      if (tier.percentBp === null) {
        return { kind: "unconfigured", reason: `Tier "${tier.label}" has no percentage set.` };
      }
      return { kind: "ok", amountCents: applyBasisPoints(depositCentsPerUnit, tier.percentBp) };
    }
    case "pct_of_replacement": {
      if (tier.percentBp === null) {
        return { kind: "unconfigured", reason: `Tier "${tier.label}" has no percentage set.` };
      }
      if (replacementValueCents === null) {
        return {
          kind: "unconfigured",
          reason: `This item has no replacement value set, so "${tier.label}" cannot be applied.`,
        };
      }
      return { kind: "ok", amountCents: applyBasisPoints(replacementValueCents, tier.percentBp) };
    }
  }
}

/** Total fees owed across a set of already-resolved line outcomes. */
export function totalFees(fees: readonly Cents[]): Cents {
  return addCents(...fees);
}
