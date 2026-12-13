import "react-native-get-random-values";
import { v7 as uuidv7 } from "uuid";
import type { ReturnSettlementPlan } from "@sammys/core";
import type { BatchedWrite } from "@sammys/sync";
import { writeLocal, writeLocalBatch } from "../sync/writeLocal";
import { loadHireLinesForAgreement } from "../hire/hireLineLookup";
import { nextDeviceReference } from "./deviceReference";

type ResolvedPlan = Extract<ReturnSettlementPlan, { kind: "ok" }>;

export interface HireReturnInput {
  readonly storeId: string;
  readonly deviceId: string;
  readonly deviceCode: string;
  readonly shiftId: string;
  readonly staffId: string;
  readonly hireAgreementId: string;
  /** hire_agreements.transaction_id — the original hire checkout this return relates to. */
  readonly originalTransactionId: string;
  readonly plan: ResolvedPlan;
  /** How any balance owed (plan.feeTransaction.balanceOwedCents) is being collected. */
  readonly owedMethod: "cash" | "card" | "eft";
  readonly owedTenderedCents?: number;
  /** How any refund (plan.refundTransaction.amountCents) is being handed back. */
  readonly refundMethod: "cash" | "card" | "eft";
}

export interface HireReturnResult {
  readonly hireReturnId: string;
  readonly feeTransactionId: string | null;
  readonly feeDeviceReference: string | null;
  readonly refundTransactionId: string | null;
  readonly refundDeviceReference: string | null;
  readonly occurredAt: string;
}

/**
 * Commits a hire return: hire_return_line_events (what actually came back and in
 * what condition), deposit_ledger (applied_to_fee/refunded), and up to two
 * transactions per returnSettlement.ts's design — a "fee" transaction (real new
 * revenue, settled by deposit_applied + whatever's still owed) and a separate
 * zero-total "refund" transaction (reusing refund.ts's proven zero-net trick).
 * Neither exists when nothing was charged or refunded this visit. Finally
 * updates hire_agreements.status — the one field on that table that's genuinely
 * client-maintained (its own schema comment says so), never the money fields.
 */
export async function hireReturnTransaction(input: HireReturnInput): Promise<HireReturnResult> {
  const occurredAt = new Date().toISOString();
  const hireReturnId = uuidv7();

  // One atomic bundle, parents before children — see writeLocalBatch/ADR-012.
  const writes: BatchedWrite[] = [];

  let feeTransactionId: string | null = null;
  let feeDeviceReference: string | null = null;
  let refundTransactionId: string | null = null;
  let refundDeviceReference: string | null = null;

  if (input.plan.feeTransaction) {
    const fee = input.plan.feeTransaction;
    feeTransactionId = uuidv7();
    feeDeviceReference = await nextDeviceReference(input.deviceId, input.deviceCode, occurredAt);
    const deviceReference = feeDeviceReference;

    writes.push({ table: "transactions", payload: {
      id: feeTransactionId,
      store_id: input.storeId,
      device_id: input.deviceId,
      shift_id: input.shiftId,
      staff_id: input.staffId,
      type: "return",
      device_reference: deviceReference,
      reverses_transaction_id: input.originalTransactionId,
      subtotal_cents: fee.totalCents,
      discount_cents: 0,
      tax_cents: 0,
      deposit_total_cents: 0,
      total_cents: fee.totalCents,
      occurred_at: occurredAt,
      recorded_at: occurredAt,
    } });

    for (const [index, line] of fee.lines.entries()) {
      writes.push({ table: "transaction_lines", payload: {
        id: uuidv7(),
        store_id: input.storeId,
        transaction_id: feeTransactionId,
        line_type: "fee",
        fee_kind: line.feeKind,
        description: `${line.feeKind[0]!.toUpperCase()}${line.feeKind.slice(1)} fee`,
        qty: 1,
        unit_price_cents: line.amountCents,
        discount_cents: 0,
        tax_cents: 0,
        sort_order: index,
        recorded_at: occurredAt,
      } });
    }

    if (fee.depositAppliedCents > 0) {
      writes.push({ table: "payments", payload: {
        id: uuidv7(),
        store_id: input.storeId,
        transaction_id: feeTransactionId,
        method: "deposit_applied",
        direction: "in",
        amount_cents: fee.depositAppliedCents,
        occurred_at: occurredAt,
        recorded_at: occurredAt,
      } });
    }

    if (fee.balanceOwedCents > 0) {
      writes.push({ table: "payments", payload: {
        id: uuidv7(),
        store_id: input.storeId,
        transaction_id: feeTransactionId,
        method: input.owedMethod,
        direction: "in",
        amount_cents: fee.balanceOwedCents,
        tendered_cents: input.owedMethod === "cash" ? (input.owedTenderedCents ?? null) : null,
        change_cents:
          input.owedMethod === "cash" && input.owedTenderedCents
            ? input.owedTenderedCents - fee.balanceOwedCents
            : null,
        occurred_at: occurredAt,
        recorded_at: occurredAt,
      } });
    }
  }

  if (input.plan.refundTransaction) {
    refundTransactionId = uuidv7();
    refundDeviceReference = await nextDeviceReference(input.deviceId, input.deviceCode, occurredAt);
    const deviceReference = refundDeviceReference;

    writes.push({ table: "transactions", payload: {
      id: refundTransactionId,
      store_id: input.storeId,
      device_id: input.deviceId,
      shift_id: input.shiftId,
      staff_id: input.staffId,
      type: "return",
      device_reference: deviceReference,
      reverses_transaction_id: input.originalTransactionId,
      subtotal_cents: 0,
      discount_cents: 0,
      tax_cents: 0,
      deposit_total_cents: 0,
      total_cents: 0,
      occurred_at: occurredAt,
      recorded_at: occurredAt,
    } });

    writes.push({ table: "payments", payload: {
      id: uuidv7(),
      store_id: input.storeId,
      transaction_id: refundTransactionId,
      method: input.refundMethod,
      direction: "out",
      amount_cents: input.plan.refundTransaction.amountCents,
      occurred_at: occurredAt,
      recorded_at: occurredAt,
    } });
  }

  writes.push({ table: "hire_returns", payload: {
    id: hireReturnId,
    store_id: input.storeId,
    hire_agreement_id: input.hireAgreementId,
    transaction_id: feeTransactionId ?? refundTransactionId ?? null,
    staff_id: input.staffId,
    occurred_at: occurredAt,
    recorded_at: occurredAt,
  } });

  for (const event of input.plan.lineEvents) {
    writes.push({ table: "hire_return_line_events", payload: {
      id: uuidv7(),
      store_id: input.storeId,
      hire_return_id: hireReturnId,
      hire_line_id: event.hireLineId,
      qty: event.qty,
      condition: event.condition,
      days_late: event.daysLate,
      late_fee_cents: event.lateFeeCents,
      damage_fee_tier_id: event.damageFeeTierId,
      damage_fee_cents: event.damageFeeCents,
      recorded_at: occurredAt,
    } });
  }

  for (const entry of input.plan.ledgerEntries) {
    writes.push({ table: "deposit_ledger", payload: {
      id: uuidv7(),
      store_id: input.storeId,
      hire_agreement_id: input.hireAgreementId,
      hire_line_id: entry.hireLineId,
      hire_return_id: hireReturnId,
      event: entry.event,
      amount_cents: entry.amountCents,
      transaction_id: feeTransactionId ?? refundTransactionId ?? null,
      staff_id: input.staffId,
      occurred_at: occurredAt,
      recorded_at: occurredAt,
    } });
  }

  await writeLocalBatch(writes);

  // The agreement status is a genuine single-row update, not part of the
  // bundle: it is queued after the batch, so it pushes after it.
  const stillOutstanding = await loadHireLinesForAgreement(input.hireAgreementId);
  await writeLocal("hire_agreements", "update", {
    id: input.hireAgreementId,
    status: stillOutstanding.length === 0 ? "returned" : "partially_returned",
    ...(stillOutstanding.length === 0 ? { closed_at: occurredAt } : {}),
    updated_at: occurredAt,
  });

  return {
    hireReturnId,
    feeTransactionId,
    feeDeviceReference,
    refundTransactionId,
    refundDeviceReference,
    occurredAt,
  };
}
