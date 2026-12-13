import "react-native-get-random-values";
import { v7 as uuidv7 } from "uuid";
import { type RefundableLine, buildRefundLines, buildStockReturns, computeRefund } from "@sammys/core";
import type { BatchedWrite } from "@sammys/sync";
import { getDb } from "../db";
import { writeLocalBatch } from "../sync/writeLocal";

export interface RefundTransactionInput {
  readonly storeId: string;
  readonly deviceId: string;
  readonly shiftId: string | null;
  readonly staffId: string;
  readonly approvedByStaffId: string;
  readonly reason: string;
  readonly originalTransactionId: string;
  readonly lines: readonly RefundableLine[];
  readonly method: "cash" | "card" | "eft";
}

/**
 * Reverses money for a subset (or all) of a prior sale's lines — see
 * packages/core/refund.ts for why the transaction itself still nets to zero even
 * though real money moves via the payment row.
 */
export interface RefundResult {
  readonly transactionId: string;
  /** What prints on the slip and identifies the refund afterwards. */
  readonly deviceReference: string;
  readonly occurredAt: string;
}

export async function refundTransaction(input: RefundTransactionInput): Promise<RefundResult> {
  if (input.lines.length === 0) throw new Error("Select at least one line to refund");

  const db = await getDb();
  const original = await db.getFirstAsync<{ id: string; type: string }>(
    `select id, type from transactions where id = $id`,
    { $id: input.originalTransactionId },
  );
  if (!original) throw new Error("Original transaction not found locally");
  if (original.type !== "sale") throw new Error("Only a completed sale can be refunded");

  const voided = await db.getFirstAsync<{ id: string }>(
    `select id from transactions where reverses_transaction_id = $id and type = 'void'`,
    { $id: input.originalTransactionId },
  );
  if (voided) throw new Error("This sale was voided — nothing to refund");

  const { totalCents, refundAmountCents } = computeRefund(input.lines);
  const refundLines = buildRefundLines(input.lines);
  const returns = buildStockReturns(input.lines);

  const occurredAt = new Date().toISOString();
  const refundTransactionId = uuidv7();
  const refundDeviceReference = `${refundTransactionId.slice(0, 8)}-REFUND`;

  // One atomic bundle, parents before children — see writeLocalBatch/ADR-012.
  const writes: BatchedWrite[] = [];

  writes.push({ table: "transactions", payload: {
    id: refundTransactionId,
    store_id: input.storeId,
    device_id: input.deviceId,
    shift_id: input.shiftId,
    staff_id: input.staffId,
    type: "refund",
    device_reference: refundDeviceReference,
    reverses_transaction_id: input.originalTransactionId,
    subtotal_cents: input.lines.reduce((sum, line) => sum + line.qty * line.unitPriceCents, 0),
    discount_cents: input.lines.reduce((sum, line) => sum + line.qty * line.unitPriceCents, 0),
    tax_cents: 0,
    total_cents: totalCents,
    approved_by_staff_id: input.approvedByStaffId,
    occurred_at: occurredAt,
    recorded_at: occurredAt,
  } });

  for (const [index, line] of refundLines.entries()) {
    writes.push({ table: "transaction_lines", payload: {
      id: uuidv7(),
      store_id: input.storeId,
      transaction_id: refundTransactionId,
      variant_id: line.variantId,
      line_type: "sale",
      description: line.description,
      qty: line.qty,
      unit_price_cents: line.unitPriceCents,
      discount_cents: line.discountCents,
      tax_cents: 0,
      sort_order: index,
      recorded_at: occurredAt,
    } });
  }

  for (const stockReturn of returns) {
    writes.push({ table: "stock_movements", payload: {
      id: uuidv7(),
      store_id: input.storeId,
      variant_id: stockReturn.variantId,
      reason: "sale_return",
      qty_delta: stockReturn.qtyDelta,
      source_table: "transactions",
      source_id: refundTransactionId,
      staff_id: input.staffId,
      device_id: input.deviceId,
      note: input.reason,
      occurred_at: occurredAt,
      recorded_at: occurredAt,
    } });
  }

  // Real money leaving the register — direction: 'out'. Valid alongside
  // total_cents = 0 because the deferred trigger only cross-checks the payment
  // sum against total_cents when total_cents is non-zero (packages/core/refund.ts).
  writes.push({ table: "payments", payload: {
    id: uuidv7(),
    store_id: input.storeId,
    transaction_id: refundTransactionId,
    method: input.method,
    direction: "out",
    amount_cents: refundAmountCents,
    occurred_at: occurredAt,
    recorded_at: occurredAt,
  } });

  writes.push({ table: "audit_log", payload: {
    id: uuidv7(),
    store_id: input.storeId,
    actor_staff_id: input.staffId,
    approver_staff_id: input.approvedByStaffId,
    device_id: input.deviceId,
    action: "refund",
    entity_table: "transactions",
    entity_id: input.originalTransactionId,
    reason: input.reason,
    occurred_at: occurredAt,
    recorded_at: occurredAt,
  } });

  await writeLocalBatch(writes);

  return { transactionId: refundTransactionId, deviceReference: refundDeviceReference, occurredAt };
}

export interface RefundableLineWithHistory extends RefundableLine {
  readonly originalQty: number;
  readonly alreadyRefundedQty: number;
}

/** Loads the original sale's lines plus how much of each has already been refunded. */
export async function loadRefundableLines(transactionId: string): Promise<readonly RefundableLineWithHistory[]> {
  const db = await getDb();

  const originalLines = await db.getAllAsync<{
    variant_id: string;
    description: string | null;
    qty: number;
    unit_price_cents: number;
  }>(
    `select variant_id, description, qty, unit_price_cents from transaction_lines
     where transaction_id = $id and line_type = 'sale'`,
    { $id: transactionId },
  );

  const alreadyRefunded = await db.getAllAsync<{ variant_id: string; qty: number }>(
    `select tl.variant_id, sum(tl.qty) as qty
     from transaction_lines tl
     join transactions t on t.id = tl.transaction_id
     where t.reverses_transaction_id = $id and t.type = 'refund'
     group by tl.variant_id`,
    { $id: transactionId },
  );
  const refundedByVariant = new Map(alreadyRefunded.map((row) => [row.variant_id, row.qty]));

  return originalLines.map((line) => ({
    variantId: line.variant_id,
    description: line.description ?? "",
    qty: 0,
    unitPriceCents: line.unit_price_cents,
    originalQty: line.qty,
    alreadyRefundedQty: refundedByVariant.get(line.variant_id) ?? 0,
  }));
}
