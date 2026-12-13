import "react-native-get-random-values";
import { v7 as uuidv7 } from "uuid";
import type { BatchedWrite } from "@sammys/sync";
import type { CartTotals, TenderInput } from "@sammys/core";
import { getDb } from "../db";
import { writeLocalBatch } from "../sync/writeLocal";
import { nextDeviceReference } from "./deviceReference";

export interface CompleteSaleInput {
  readonly storeId: string;
  readonly deviceId: string;
  readonly deviceCode: string;
  readonly shiftId: string;
  readonly staffId: string;
  readonly totals: CartTotals;
  readonly payments: readonly TenderInput[];
  /** transactions.customer_id is nullable — a walk-in sale legitimately has none. */
  readonly customerId?: string | null;
  /**
   * Where the graduate studied, captured onto every line.
   *
   * On the line rather than only on the transaction because a line is what
   * reporting counts, and because it has to stay true after the fact: a
   * customer's institution can be corrected later, but what was sold that day
   * was sold to a graduate of the institution recorded at the time. Null for a
   * walk-in, which is the ordinary case.
   */
  readonly institutionId?: string | null;
  /**
   * The faculty and the colour it implied, snapshotted.
   *
   * `resolvedColour` is stored rather than looked up later on purpose: if the
   * office corrects a faculty's colour next month, this gown must keep saying
   * what it was actually made in, or a return cannot be checked against what
   * went out.
   */
  readonly facultyId?: string | null;
  readonly resolvedColour?: string | null;
  /**
   * Set when the purchase is being sent.
   *
   * The fee is already one of the `fee` lines above; this is what the money
   * cannot say — which courier, and where to. Written as a deliveries row
   * against this transaction (migration 20260911090000), so a sale that has to
   * leave the shop can be found and acted on rather than being a line item
   * nobody can action.
   */
  readonly delivery?: {
    readonly provider: string;
    readonly feeCents: number;
    readonly destinationAddress: string | null;
  };
  /** Set only when a discount was applied; an approved one is written to audit_log. */
  readonly discount?: {
    readonly amountCents: number;
    readonly approvedByStaffId: string | null;
    readonly reason: string | null;
  };
}

export interface CompleteSaleResult {
  readonly transactionId: string;
  readonly deviceReference: string;
  readonly occurredAt: string;
}

/**
 * Commits a sale: transaction + lines + payments + stock movements, all through
 * writeLocalBatch so every row lands in SQLite and the outbox together
 * (CLAUDE.md rule 10's shape) and reaches the server as one atomic unit
 * (ADR-012 — the header alone would fail the deferred totals check). Nothing
 * here waits on the network — the sale is done the moment this resolves.
 */
export async function completeSale(input: CompleteSaleInput): Promise<CompleteSaleResult> {
  const occurredAt = new Date().toISOString();
  const transactionId = uuidv7();

  const deviceReference = await nextDeviceReference(input.deviceId, input.deviceCode, occurredAt);

  // Made-to-order garments have no bin to come out of: the gown is made when it
  // is bought. Writing a "sold" movement for one would drive a shelf that never
  // held it steadily negative, and since levels are derived from the ledger
  // there would be nothing to correct except by another adjustment.
  //
  // Read here rather than carried on the cart line so it comes from the same
  // row the admin edits — a stale flag copied into a parked sale last week must
  // not decide this.
  const untracked = await stockUntrackedVariants(
    input.totals.lines
      .map((line) => line.variantId)
      .filter((id): id is string => id !== null),
  );

  // One atomic bundle, parents before children — see writeLocalBatch/ADR-012.
  const writes: BatchedWrite[] = [];

  writes.push({ table: "transactions", payload: {
    id: transactionId,
    store_id: input.storeId,
    device_id: input.deviceId,
    shift_id: input.shiftId,
    staff_id: input.staffId,
    customer_id: input.customerId ?? null,
    type: "sale",
    device_reference: deviceReference,
    subtotal_cents: input.totals.subtotalCents,
    discount_cents: input.totals.discountCents,
    tax_cents: input.totals.taxCents,
    deposit_total_cents: 0,
    total_cents: input.totals.totalCents,
    occurred_at: occurredAt,
    recorded_at: occurredAt,
  } });

  for (const [index, line] of input.totals.lines.entries()) {
    writes.push({ table: "transaction_lines", payload: {
      id: uuidv7(),
      store_id: input.storeId,
      transaction_id: transactionId,
      variant_id: line.variantId,
      line_type: line.kind === "fee" ? "fee" : line.kind === "hire" ? "hire" : "sale",
      fee_kind: line.kind === "fee" ? (line.feeKind ?? "other") : null,
      description: line.description,
      qty: line.qty,
      unit_price_cents: line.unitPriceCents,
      discount_cents: line.discountCents,
      tax_cents: line.taxCents,
      institution_id: input.institutionId ?? null,
      faculty_id: input.facultyId ?? null,
      resolved_colour: input.resolvedColour ?? null,
      sort_order: index,
      recorded_at: occurredAt,
    } });

    // A fee has no variant and moves no stock — an alteration charge takes
    // nothing off a shelf. stock_movements.variant_id is NOT NULL, so writing
    // one would not merely be pointless: it would fail the batch that is the
    // sale, and the sale is what the customer is standing there for.
    if (line.variantId === null) continue;
    if (untracked.has(line.variantId)) continue;

    writes.push({ table: "stock_movements", payload: {
      id: uuidv7(),
      store_id: input.storeId,
      variant_id: line.variantId,
      reason: "sold",
      qty_delta: -line.qty,
      source_table: "transactions",
      source_id: transactionId,
      staff_id: input.staffId,
      device_id: input.deviceId,
      occurred_at: occurredAt,
      recorded_at: occurredAt,
    } });
  }

  for (const payment of input.payments) {
    writes.push({ table: "payments", payload: {
      id: uuidv7(),
      store_id: input.storeId,
      transaction_id: transactionId,
      method: payment.method,
      direction: "in",
      amount_cents: payment.amountCents,
      tendered_cents: payment.tenderedCents ?? null,
      change_cents:
        payment.method === "cash" && payment.tenderedCents
          ? payment.tenderedCents - payment.amountCents
          : null,
      occurred_at: occurredAt,
      recorded_at: occurredAt,
    } });
  }


  // §8/§20: a discount that needed a manager's PIN is an override and must be
  // auditable — actor, approver, reason and the amount, in the same atomic
  // batch as the sale itself so the two can never disagree.
  if (input.discount && input.discount.amountCents > 0 && input.discount.approvedByStaffId) {
    writes.push({ table: "audit_log", payload: {
      id: uuidv7(),
      store_id: input.storeId,
      actor_staff_id: input.staffId,
      approver_staff_id: input.discount.approvedByStaffId,
      device_id: input.deviceId,
      action: "discount_applied",
      entity_table: "transactions",
      entity_id: transactionId,
      reason: input.discount.reason,
      // Object, not a JSON string: toSqliteValue stringifies it for SQLite,
      // and jsonb_populate_record needs a real object to land as jsonb.
      after_value: { discount_cents: input.discount.amountCents },
      occurred_at: occurredAt,
      recorded_at: occurredAt,
    } });
  }

  // In the same batch as the sale, not after it: a delivery that failed to save
  // would leave a parcel charged for with no address and no courier, and the
  // cashier none the wiser.
  if (input.delivery) {
    writes.push({ table: "deliveries", payload: {
      id: uuidv7(),
      store_id: input.storeId,
      order_id: null,
      transaction_id: transactionId,
      provider: input.delivery.provider,
      status: "pending",
      fee_cents: input.delivery.feeCents,
      destination_address: input.delivery.destinationAddress,
      created_at: occurredAt,
      updated_at: occurredAt,
    } });
  }

  await writeLocalBatch(writes);

  return { transactionId, deviceReference, occurredAt };
}

/**
 * The variants a sale must not move stock for.
 *
 * Anything flagged made-to-order or explicitly not stock tracked. Falls back to
 * tracking everything if the lookup fails: under-recording a movement leaves the
 * ledger permanently wrong, whereas an extra movement on a genuinely untracked
 * variant is visible and correctable.
 */
async function stockUntrackedVariants(variantIds: readonly string[]): Promise<ReadonlySet<string>> {
  const unique = [...new Set(variantIds)];
  if (unique.length === 0) return new Set();
  try {
    const db = await getDb();
    const rows = await db.getAllAsync<{ id: string }>(
      `select id from product_variants
       where id in (${unique.map((_id, index) => `$id${index}`).join(",")})
         and (is_made_to_order = 1 or is_stock_tracked = 0)`,
      Object.fromEntries(unique.map((id, index) => [`$id${index}`, id])),
    );
    return new Set(rows.map((row) => row.id));
  } catch {
    return new Set();
  }
}
