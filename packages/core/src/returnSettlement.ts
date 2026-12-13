/**
 * Turns a hire-return settlement into the exact rows the server schema needs —
 * the part `deposits.ts`'s `settleHireReturn` deliberately stops short of, since
 * that module's job is the settlement math, not the DB shape.
 *
 * Two things make this non-trivial:
 *
 * 1. `transaction_lines` can't carry a negative qty or price. A return can, in
 *    the same visit, both owe money on one line (a lost item's replacement
 *    exceeds its deposit) and owe a refund on another (a clean item's deposit).
 *    Fees are real new revenue — not a reversal of a prior sale — so they can't
 *    be netted to zero the way `refund.ts` nets a plain refund. The resolution:
 *    up to two transactions. A "fee" transaction (only if any fee was actually
 *    charged) uses the *gross* late+damage+loss fee total as `total_cents`,
 *    settled by a `deposit_applied` payment for whatever the deposit covered
 *    plus a real-money payment for whatever's left owing — this is exactly what
 *    the `deposit_applied` payment method exists for, and it reconciles cleanly
 *    under the normal (non-zero) total-validation rule with no special casing.
 *    A separate zero-total "refund" transaction (only if any deposit is being
 *    handed back) reuses `refund.ts`'s already-proven trick: the deferred
 *    total-validation trigger skips the payment-sum check when `total_cents`
 *    is zero, which is what lets a real non-zero `direction: 'out'` payment
 *    coexist with a zeroed transaction total.
 *
 * 2. `hire_return_line_events` wants one row per (hire line, condition) — but
 *    `settleHireReturn`'s per-line output is already aggregated across
 *    condition groups. This re-derives the per-group breakdown using the same
 *    exported pure functions (`calculateLateFee`/`calculateDamageFee`) that
 *    `settleHireReturn` used internally, so there's no risk of the two
 *    disagreeing — same inputs, same pure functions, same answer.
 */

import { type Cents, addCents, multiplyCents } from "./money";
import {
  type DepositLedgerEntry,
  type HireLineState,
  type ReturnedLineInput,
  type SettlementResult,
  settleHireReturn,
} from "./deposits";
import { type DamageFeeTier, type FeeResult, type HirePolicy, calculateDamageFee, calculateLateFee, daysLate } from "./fees";

export interface HireReturnLineEventPlan {
  readonly hireLineId: string;
  readonly qty: number;
  readonly condition: "ok" | "damaged" | "lost";
  readonly daysLate: number;
  readonly lateFeeCents: Cents;
  readonly damageFeeTierId: string | null;
  readonly damageFeeCents: Cents;
}

export interface FeeTransactionPlan {
  /** = depositAppliedCents + balanceOwedCents, exactly — what payments must sum to. */
  readonly totalCents: Cents;
  readonly lines: readonly { readonly feeKind: "late" | "damage" | "loss"; readonly amountCents: Cents }[];
  readonly depositAppliedCents: Cents;
  readonly balanceOwedCents: Cents;
}

export interface RefundTransactionPlan {
  readonly amountCents: Cents;
}

export type ReturnSettlementPlan =
  | {
      readonly kind: "ok";
      readonly lineEvents: readonly HireReturnLineEventPlan[];
      readonly ledgerEntries: readonly DepositLedgerEntry[];
      /** null when nothing was actually charged this visit. */
      readonly feeTransaction: FeeTransactionPlan | null;
      /** null when nothing is being handed back this visit. */
      readonly refundTransaction: RefundTransactionPlan | null;
    }
  | { readonly kind: "unconfigured"; readonly reasons: readonly string[] }
  | { readonly kind: "invalid"; readonly errors: readonly string[] };

function requireResolvedFee(result: FeeResult): Cents {
  if (result.kind !== "ok") {
    // settleHireReturn already validated every group resolves a fee (it returns
    // "unconfigured" as a whole-result kind otherwise, checked below before this
    // ever runs) — reaching this is a real bug, not a user-input state to handle.
    throw new Error(`Fee unresolved after settlement already validated it: ${result.reason}`);
  }
  return result.amountCents;
}

export function buildReturnSettlement(
  lines: readonly HireLineState[],
  returned: readonly ReturnedLineInput[],
  policy: HirePolicy,
  damageTiers: readonly DamageFeeTier[],
  returnedAt: Date,
  depositPoolCents: Cents,
): ReturnSettlementPlan {
  const settlement: SettlementResult = settleHireReturn(
    lines,
    returned,
    policy,
    damageTiers,
    returnedAt,
    depositPoolCents,
  );
  if (settlement.kind !== "ok") return settlement;

  const lineEvents: HireReturnLineEventPlan[] = [];
  let lateTotal: Cents = 0;
  let damageTotal: Cents = 0;
  let lossTotal: Cents = 0;

  for (const input of returned) {
    const line = lines.find((candidate) => candidate.id === input.hireLineId);
    if (!line) continue; // settleHireReturn already rejected unknown lines
    const days = daysLate(line.dueDate, returnedAt, policy.gracePeriodDays);

    if (input.qtyOk > 0) {
      const fee = calculateLateFee(policy, line.dueDate, returnedAt, input.qtyOk);
      lineEvents.push({
        hireLineId: line.id,
        qty: input.qtyOk,
        condition: "ok",
        daysLate: days,
        lateFeeCents: fee,
        damageFeeTierId: null,
        damageFeeCents: 0,
      });
      lateTotal = addCents(lateTotal, fee);
    }

    if (input.qtyDamaged > 0) {
      const late = calculateLateFee(policy, line.dueDate, returnedAt, input.qtyDamaged);
      const perUnit = requireResolvedFee(
        calculateDamageFee(damageTiers, "damaged", input.damageTierId, line.depositCentsPerUnit, line.replacementValueCents),
      );
      const damage = multiplyCents(perUnit, input.qtyDamaged);
      lineEvents.push({
        hireLineId: line.id,
        qty: input.qtyDamaged,
        condition: "damaged",
        daysLate: days,
        lateFeeCents: late,
        damageFeeTierId: input.damageTierId,
        damageFeeCents: damage,
      });
      lateTotal = addCents(lateTotal, late);
      damageTotal = addCents(damageTotal, damage);
    }

    if (input.qtyLost > 0) {
      const late = calculateLateFee(policy, line.dueDate, returnedAt, input.qtyLost);
      const perUnit = requireResolvedFee(
        calculateDamageFee(damageTiers, "lost", input.lossTierId, line.depositCentsPerUnit, line.replacementValueCents),
      );
      const loss = multiplyCents(perUnit, input.qtyLost);
      lineEvents.push({
        hireLineId: line.id,
        qty: input.qtyLost,
        condition: "lost",
        daysLate: days,
        lateFeeCents: late,
        damageFeeTierId: input.lossTierId,
        damageFeeCents: loss,
      });
      lateTotal = addCents(lateTotal, late);
      lossTotal = addCents(lossTotal, loss);
    }
  }

  const grossFees = addCents(lateTotal, damageTotal, lossTotal);
  const depositAppliedCents = settlement.depositAppliedCents;
  const balanceOwedCents = settlement.totalOwedCents;

  const feeLines: FeeTransactionPlan["lines"] = [
    ...(lateTotal > 0 ? [{ feeKind: "late" as const, amountCents: lateTotal }] : []),
    ...(damageTotal > 0 ? [{ feeKind: "damage" as const, amountCents: damageTotal }] : []),
    ...(lossTotal > 0 ? [{ feeKind: "loss" as const, amountCents: lossTotal }] : []),
  ];

  return {
    kind: "ok",
    lineEvents,
    ledgerEntries: settlement.ledgerEntries,
    feeTransaction:
      grossFees > 0 ? { totalCents: grossFees, lines: feeLines, depositAppliedCents, balanceOwedCents } : null,
    refundTransaction: settlement.totalRefundCents > 0 ? { amountCents: settlement.totalRefundCents } : null,
  };
}
