import "react-native-get-random-values";
import { v7 as uuidv7 } from "uuid";
import type { BatchedWrite } from "@sammys/sync";
import { type CartTotals, type TenderInput, applyFlatHireDeposit } from "@sammys/core";
import { writeLocalBatch } from "../sync/writeLocal";
import { nextDeviceReference } from "./deviceReference";

export interface HireDetails {
  readonly customerId: string;
  /** Where the graduate studied, captured onto each line. Null for a walk-in. */
  readonly institutionId?: string | null;
  /** The faculty and its colour as they stood at the time — see completeSale. */
  readonly facultyId?: string | null;
  readonly resolvedColour?: string | null;
  readonly hirePolicyId: string;
  /** YYYY-MM-DD */
  /**
   * When the customer takes the gown, which is not always the day they pay.
   *
   * hire_start was the sale date, so a graduate paying in September for an
   * October ceremony started their hire period immediately and could be
   * overdue before collecting. The period runs from here.
   */
  readonly collectionDate: string;
  readonly dueDate: string;
}

export interface HireCheckoutInput {
  readonly storeId: string;
  readonly deviceId: string;
  readonly deviceCode: string;
  readonly shiftId: string;
  readonly staffId: string;
  readonly totals: CartTotals;
  readonly payments: readonly TenderInput[];
  /** Set only when a discount was applied; an approved one is written to audit_log. */
  readonly discount?: {
    readonly amountCents: number;
    readonly approvedByStaffId: string | null;
    readonly reason: string | null;
  };
  readonly hire: HireDetails;
  /** The one flat deposit for this whole agreement (hire_policies.default_deposit_cents), not totals.depositTotalCents. */
  readonly depositCents: number;
}

export interface HireCheckoutResult {
  readonly transactionId: string;
  readonly hireAgreementId: string;
  readonly deviceReference: string;
  readonly occurredAt: string;
}

/**
 * Commits a hire (or a mixed sale+hire cart): transaction + lines + stock
 * movements + payments exactly like completeSale, plus the hire-specific rows
 * (hire_agreements, hire_lines, deposit_ledger) — all through writeLocal, so
 * every row lands in SQLite and the outbox together (CLAUDE.md rule 10's shape).
 * `input.depositCents` is the one flat deposit for the whole agreement
 * (ADR-011) — not a sum of each line's own deposit, see applyFlatHireDeposit.
 * This only ever writes the initial "held" ledger event; settlement math
 * (packages/core's settleHireReturn) happens later, on return.
 */
export async function hireCheckout(input: HireCheckoutInput): Promise<HireCheckoutResult> {
  const occurredAt = new Date().toISOString();
  const hireStart = input.hire.collectionDate;
  const transactionId = uuidv7();
  const hireAgreementId = uuidv7();

  const deviceReference = await nextDeviceReference(input.deviceId, input.deviceCode, occurredAt);
  const allHire = input.totals.lines.every((line) => line.kind === "hire");
  const { depositCents, totalCents } = applyFlatHireDeposit(input.totals, input.depositCents);

  // One atomic bundle, parents before children — see writeLocalBatch/ADR-012.
  const writes: BatchedWrite[] = [];

  writes.push({ table: "transactions", payload: {
    id: transactionId,
    store_id: input.storeId,
    device_id: input.deviceId,
    shift_id: input.shiftId,
    staff_id: input.staffId,
    customer_id: input.hire.customerId,
    type: allHire ? "hire" : "mixed",
    device_reference: deviceReference,
    subtotal_cents: input.totals.subtotalCents,
    discount_cents: input.totals.discountCents,
    tax_cents: input.totals.taxCents,
    deposit_total_cents: depositCents,
    total_cents: totalCents,
    occurred_at: occurredAt,
    recorded_at: occurredAt,
  } });

  writes.push({ table: "hire_agreements", payload: {
    id: hireAgreementId,
    store_id: input.storeId,
    transaction_id: transactionId,
    customer_id: input.hire.customerId,
    hire_policy_id: input.hire.hirePolicyId,
    hire_start: hireStart,
    due_date: input.hire.dueDate,
    status: "active",
    created_at: occurredAt,
    updated_at: occurredAt,
  } });

  for (const [index, line] of input.totals.lines.entries()) {
    const transactionLineId = uuidv7();
    writes.push({ table: "transaction_lines", payload: {
      id: transactionLineId,
      store_id: input.storeId,
      transaction_id: transactionId,
      variant_id: line.variantId,
      line_type: line.kind === "hire" ? "hire" : "sale",
      description: line.description,
      qty: line.qty,
      unit_price_cents: line.unitPriceCents,
      discount_cents: line.discountCents,
      tax_cents: line.taxCents,
      // Same capture as a plain sale: a hire to a Wits graduate has to count
      // toward Wits in reporting, and a hire always has a customer.
      institution_id: input.hire.institutionId ?? null,
      faculty_id: input.hire.facultyId ?? null,
      resolved_colour: input.hire.resolvedColour ?? null,
      sort_order: index,
      recorded_at: occurredAt,
    } });

    writes.push({ table: "stock_movements", payload: {
      id: uuidv7(),
      store_id: input.storeId,
      variant_id: line.variantId,
      reason: line.kind === "hire" ? "hire_out" : "sold",
      qty_delta: -line.qty,
      source_table: "transactions",
      source_id: transactionId,
      staff_id: input.staffId,
      device_id: input.deviceId,
      occurred_at: occurredAt,
      recorded_at: occurredAt,
    } });

    if (line.kind === "hire") {
      // deposit_cents_per_unit stays populated with this item's own nominal
      // figure (product_variants.deposit_cents) even though it's not what's
      // charged anymore — it remains the right basis for the damage/loss fee
      // tiers' pct_of_deposit calculation (packages/core/src/fees.ts), which
      // is about an item's own configured value, not what was collected.
      writes.push({ table: "hire_lines", payload: {
        id: uuidv7(),
        store_id: input.storeId,
        hire_agreement_id: hireAgreementId,
        transaction_line_id: transactionLineId,
        variant_id: line.variantId,
        qty_out: line.qty,
        deposit_cents_per_unit: line.depositCentsPerUnit ?? 0,
        due_date: input.hire.dueDate,
      } });
    }
  }

  // One flat deposit for the whole agreement (see applyFlatHireDeposit) — not
  // itemized per hire line, so there's no per-line transaction_lines "deposit"
  // row anymore; transactions.deposit_total_cents and this single ledger entry
  // are the full representation now.
  if (depositCents > 0) {
    writes.push({ table: "deposit_ledger", payload: {
      id: uuidv7(),
      store_id: input.storeId,
      hire_agreement_id: hireAgreementId,
      hire_line_id: null,
      event: "held",
      amount_cents: depositCents,
      transaction_id: transactionId,
      staff_id: input.staffId,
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

  await writeLocalBatch(writes);

  return { transactionId, hireAgreementId, deviceReference, occurredAt };
}
