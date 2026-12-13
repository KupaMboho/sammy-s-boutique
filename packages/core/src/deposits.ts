/**
 * Deposit settlement on a hire return.
 *
 * Deposits are a liability, not revenue (BRIEF §6). This module never produces a single
 * "net" figure and stops there — it produces the individual ledger events, because
 * "deposits held", "deposits refunded" and "deposits forfeited" are three distinct
 * reportable numbers and only the forfeited portion is ever income. Collapsing them
 * into one net movement is exactly the mistake that corrupts the P&L.
 */

import { type Cents, addCents, assertNonNegative, multiplyCents, subtractCents } from "./money";
import { type DamageFeeTier, type FeeResult, type HirePolicy, calculateDamageFee, calculateLateFee } from "./fees";

/**
 * `applied_to_fee` vs `forfeited` is an accounting distinction, not a synonym:
 *
 * - `applied_to_fee` — a fee was raised (late/damage/loss) and the deposit settles it.
 *   The fee is the revenue; the deposit liability is discharged against it.
 * - `forfeited` — the shop keeps the deposit with no fee line behind it. This is the
 *   only case where the deposit itself becomes income.
 *
 * Settlement therefore never emits `forfeited` automatically. It is written by an
 * explicit manager action, because no rule in the brief says when a deposit is kept
 * outright rather than applied to a quantified charge (OQ10, OQ23).
 */
export type DepositEvent = "held" | "refunded" | "forfeited" | "applied_to_fee";

export interface DepositLedgerEntry {
  readonly event: DepositEvent;
  readonly amountCents: Cents;
  /** null for an agreement-level entry (the flat deposit isn't tied to one item). */
  readonly hireLineId: string | null;
  readonly note?: string;
}

export interface HireLineState {
  readonly id: string;
  readonly variantId: string;
  readonly qtyOut: number;
  readonly qtyReturned: number;
  readonly qtyLost: number;
  readonly qtyDamaged: number;
  readonly depositCentsPerUnit: Cents;
  readonly replacementValueCents: Cents | null;
  readonly dueDate: Date;
}

/** What the cashier says is coming back over the counter, for one hire line. */
export interface ReturnedLineInput {
  readonly hireLineId: string;
  readonly qtyOk: number;
  readonly qtyDamaged: number;
  readonly qtyLost: number;
  readonly damageTierId: string | null;
  readonly lossTierId: string | null;
}

export interface LineFeeSettlement {
  readonly hireLineId: string;
  readonly qtySettled: number;
  readonly lateFeeCents: Cents;
  readonly damageFeeCents: Cents;
  readonly lossFeeCents: Cents;
}

export type SettlementResult =
  | {
      readonly kind: "ok";
      readonly lines: readonly LineFeeSettlement[];
      readonly totalFeesCents: Cents;
      /** How much of depositPoolCents was applied against totalFeesCents. */
      readonly depositAppliedCents: Cents;
      readonly totalRefundCents: Cents;
      /** Positive when fees exceed what was available in the pool. */
      readonly totalOwedCents: Cents;
      readonly ledgerEntries: readonly DepositLedgerEntry[];
    }
  | { readonly kind: "unconfigured"; readonly reasons: readonly string[] }
  | { readonly kind: "invalid"; readonly errors: readonly string[] };

/**
 * A hire agreement is charged one flat deposit regardless of how many items are
 * on it (ADR-011, superseding OQ23's original per-item/pooled-sum framing) — so
 * settlement pools deposit application across the *whole return event*, not per
 * line: every line's own fees are computed independently (unchanged), summed
 * into one total, and `depositPoolCents` (whatever remains of the agreement's
 * flat deposit — see `deposit_balances`/`hire_agreements.deposit_remaining_cents`)
 * is applied against that single total. A line's own `depositCentsPerUnit`
 * stays relevant only as the basis for `pct_of_deposit` damage/loss fee tiers —
 * it is no longer a per-line pool of releasable cash.
 *
 * One consequence worth stating plainly: which return event a fee lands on can
 * matter. If an agreement's first partial return includes a big loss fee, that
 * return can consume the whole pool, leaving nothing to refund against a later,
 * clean return on the same agreement. That is the natural behaviour of "one
 * pool covers the whole agreement," not a bug to design around.
 */
export function settleHireReturn(
  lines: readonly HireLineState[],
  returned: readonly ReturnedLineInput[],
  policy: HirePolicy,
  damageTiers: readonly DamageFeeTier[],
  returnedAt: Date,
  depositPoolCents: Cents,
): SettlementResult {
  const errors: string[] = [];
  const unconfigured: string[] = [];
  const settlements: LineFeeSettlement[] = [];
  let totalFees: Cents = 0;

  for (const input of returned) {
    const line = lines.find((candidate) => candidate.id === input.hireLineId);
    if (!line) {
      errors.push(`Hire line ${input.hireLineId} is not part of this agreement.`);
      continue;
    }

    const qtySettled = input.qtyOk + input.qtyDamaged + input.qtyLost;
    if (qtySettled <= 0) {
      errors.push(`Nothing to return on line ${line.id}.`);
      continue;
    }

    // Over-return guard: a partial return is normal, returning more than went out is not.
    const alreadySettled = line.qtyReturned + line.qtyLost + line.qtyDamaged;
    const outstanding = line.qtyOut - alreadySettled;
    if (qtySettled > outstanding) {
      errors.push(
        `Line ${line.id}: returning ${qtySettled} but only ${outstanding} of ${line.qtyOut} remain outstanding.`,
      );
      continue;
    }

    // Late fee applies to everything coming back late, whatever condition it is in.
    const lateFeePerUnit = calculateLateFee(policy, line.dueDate, returnedAt, 1);

    const damageFeePerUnit = resolvePerUnitFee(
      damageTiers,
      "damaged",
      input.damageTierId,
      input.qtyDamaged,
      line,
      unconfigured,
    );
    const lossFeePerUnit = resolvePerUnitFee(
      damageTiers,
      "lost",
      input.lossTierId,
      input.qtyLost,
      line,
      unconfigured,
    );

    const lateFeeCents = multiplyCents(lateFeePerUnit, qtySettled);
    const damageFeeCents = multiplyCents(damageFeePerUnit, input.qtyDamaged);
    const lossFeeCents = multiplyCents(lossFeePerUnit, input.qtyLost);

    settlements.push({ hireLineId: line.id, qtySettled, lateFeeCents, damageFeeCents, lossFeeCents });
    totalFees = addCents(totalFees, lateFeeCents, damageFeeCents, lossFeeCents);
  }

  if (errors.length > 0) return { kind: "invalid", errors };
  if (unconfigured.length > 0) return { kind: "unconfigured", reasons: unconfigured };

  const depositAppliedCents = Math.min(depositPoolCents, totalFees);
  const totalRefundCents = subtractCents(depositPoolCents, depositAppliedCents);
  const totalOwedCents = subtractCents(totalFees, depositAppliedCents);

  const ledger: DepositLedgerEntry[] = [];
  if (depositAppliedCents > 0) {
    ledger.push({
      event: "applied_to_fee",
      amountCents: depositAppliedCents,
      hireLineId: null,
      note: "Deposit applied to late/damage/loss fees",
    });
  }
  if (totalRefundCents > 0) {
    ledger.push({ event: "refunded", amountCents: totalRefundCents, hireLineId: null });
  }

  return {
    kind: "ok",
    lines: settlements,
    totalFeesCents: totalFees,
    depositAppliedCents,
    totalRefundCents,
    totalOwedCents,
    ledgerEntries: ledger,
  };
}

function resolvePerUnitFee(
  tiers: readonly DamageFeeTier[],
  condition: "damaged" | "lost",
  tierId: string | null,
  qty: number,
  line: HireLineState,
  unconfigured: string[],
): Cents {
  if (qty <= 0) return 0;

  const result: FeeResult = calculateDamageFee(
    tiers,
    condition,
    tierId,
    line.depositCentsPerUnit,
    line.replacementValueCents,
  );

  if (result.kind === "unconfigured") {
    unconfigured.push(result.reason);
    return 0;
  }
  assertNonNegative(result.amountCents, `${condition} fee`);
  return result.amountCents;
}

export interface HireLineSyncedState {
  readonly id: string;
  readonly qtyOut: number;
  readonly qtyReturned: number;
  readonly qtyLost: number;
  readonly qtyDamaged: number;
}

/** A return event not yet synced back from the server. */
export interface UnsyncedReturnEvent {
  readonly hireLineId: string;
  readonly qty: number;
  readonly condition: "ok" | "damaged" | "lost";
}

export interface ProjectedHireLine extends HireLineSyncedState {
  readonly qtyOutstanding: number;
}

/**
 * `hire_lines.qty_returned/qty_lost/qty_damaged` are server-trigger-derived from
 * the append-only `hire_return_line_events` stream (mirrors `stock.ts`'s
 * `projectStockLevel` exactly, for the same reason: never locally UPDATE a
 * quantity a server trigger owns, or a synced-back increment double-counts on
 * top of a client-computed one). This replays any local return events not yet
 * pushed over the last-synced `hire_lines` row, so two partial returns against
 * the same agreement both done offline, before the tablet ever reconnects,
 * still see each other's effect immediately.
 */
export function projectHireLineOutstanding(
  syncedLine: HireLineSyncedState,
  unsyncedEvents: readonly UnsyncedReturnEvent[],
): ProjectedHireLine {
  let qtyReturned = syncedLine.qtyReturned;
  let qtyLost = syncedLine.qtyLost;
  let qtyDamaged = syncedLine.qtyDamaged;

  for (const event of unsyncedEvents) {
    if (event.hireLineId !== syncedLine.id) continue;
    if (event.condition === "ok") qtyReturned += event.qty;
    else if (event.condition === "damaged") qtyDamaged += event.qty;
    else qtyLost += event.qty;
  }

  return {
    ...syncedLine,
    qtyReturned,
    qtyLost,
    qtyDamaged,
    qtyOutstanding: syncedLine.qtyOut - (qtyReturned + qtyLost + qtyDamaged),
  };
}
