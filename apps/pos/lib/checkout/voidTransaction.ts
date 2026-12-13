import "react-native-get-random-values";
import { v7 as uuidv7 } from "uuid";
import { type VoidableLine, buildStockReversals, buildVoidLines, computeVoidTotals } from "@sammys/core";
import type { BatchedWrite } from "@sammys/sync";
import { getDb } from "../db";
import { writeLocalBatch } from "../sync/writeLocal";

export interface VoidTransactionInput {
  readonly storeId: string;
  readonly deviceId: string;
  readonly shiftId: string | null;
  readonly staffId: string;
  readonly approvedByStaffId: string;
  readonly reason: string;
  readonly originalTransactionId: string;
}

/**
 * Reverses a completed sale (see packages/core/void.ts for why this nets to zero
 * rather than using negative amounts). Writes a compensating transaction — the
 * original row is never touched (CLAUDE.md rule 5).
 */
export async function voidTransaction(input: VoidTransactionInput): Promise<string> {
  const db = await getDb();
  const original = await db.getFirstAsync<{ id: string; type: string }>(
    `select id, type from transactions where id = $id`,
    { $id: input.originalTransactionId },
  );
  if (!original) throw new Error("Original transaction not found locally");
  if (original.type === "void") throw new Error("Cannot void a void");

  const alreadyVoided = await db.getFirstAsync<{ id: string }>(
    `select id from transactions where reverses_transaction_id = $id and type = 'void'`,
    { $id: input.originalTransactionId },
  );
  if (alreadyVoided) throw new Error("This sale has already been voided");

  const originalLines = await db.getAllAsync<{ variant_id: string; description: string | null; qty: number; unit_price_cents: number }>(
    `select variant_id, description, qty, unit_price_cents from transaction_lines where transaction_id = $id and line_type = 'sale'`,
    { $id: input.originalTransactionId },
  );
  if (originalLines.length === 0) throw new Error("No lines found on the original transaction");

  const voidableLines: VoidableLine[] = originalLines.map((line) => ({
    variantId: line.variant_id,
    description: line.description ?? "",
    qty: line.qty,
    unitPriceCents: line.unit_price_cents,
  }));

  const totals = computeVoidTotals(voidableLines);
  const voidLines = buildVoidLines(voidableLines);
  const reversals = buildStockReversals(voidableLines);

  const occurredAt = new Date().toISOString();
  const voidTransactionId = uuidv7();

  // One atomic bundle, parents before children — see writeLocalBatch/ADR-012.
  const writes: BatchedWrite[] = [];

  writes.push({ table: "transactions", payload: {
    id: voidTransactionId,
    store_id: input.storeId,
    device_id: input.deviceId,
    shift_id: input.shiftId,
    staff_id: input.staffId,
    type: "void",
    device_reference: `${voidTransactionId.slice(0, 8)}-VOID`,
    reverses_transaction_id: input.originalTransactionId,
    subtotal_cents: totals.subtotalCents,
    discount_cents: totals.discountCents,
    tax_cents: totals.taxCents,
    total_cents: totals.totalCents,
    approved_by_staff_id: input.approvedByStaffId,
    void_reason: input.reason,
    occurred_at: occurredAt,
    recorded_at: occurredAt,
  } });

  for (const [index, line] of voidLines.entries()) {
    writes.push({ table: "transaction_lines", payload: {
      id: uuidv7(),
      store_id: input.storeId,
      transaction_id: voidTransactionId,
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

  for (const reversal of reversals) {
    writes.push({ table: "stock_movements", payload: {
      id: uuidv7(),
      store_id: input.storeId,
      variant_id: reversal.variantId,
      reason: "void_reversal",
      qty_delta: reversal.qtyDelta,
      source_table: "transactions",
      source_id: voidTransactionId,
      staff_id: input.staffId,
      device_id: input.deviceId,
      note: input.reason,
      occurred_at: occurredAt,
      recorded_at: occurredAt,
    } });
  }

  // Every manager override writes an audit_log row with actor, approver and reason
  // (BRIEF §5.3) — the void transaction row itself carries void_reason too, but
  // audit_log is the cross-action record admin's audit screen reads uniformly.
  writes.push({ table: "audit_log", payload: {
    id: uuidv7(),
    store_id: input.storeId,
    actor_staff_id: input.staffId,
    approver_staff_id: input.approvedByStaffId,
    device_id: input.deviceId,
    action: "void_sale",
    entity_table: "transactions",
    entity_id: input.originalTransactionId,
    reason: input.reason,
    occurred_at: occurredAt,
    recorded_at: occurredAt,
  } });

  await writeLocalBatch(writes);

  return voidTransactionId;
}
