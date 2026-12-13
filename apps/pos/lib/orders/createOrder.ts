import "react-native-get-random-values";
import { v7 as uuidv7 } from "uuid";
import { MIN_DELIVERY_FEE_CENTS } from "@sammys/core";
import type { BatchedWrite } from "@sammys/sync";
import { writeLocal, writeLocalBatch } from "../sync/writeLocal";
import { getDb } from "../db";

/**
 * `courier_delivery` is no longer offered when raising an order — sending a
 * purchase is taken at checkout instead. It stays in the union because orders
 * already raised that way still have to load and read correctly.
 */
export type OrderType = "custom_manufacture" | "courier_delivery" | "institution_bulk";
export type DeliveryProvider = "pep_paxi" | "aramex" | "courier_guy" | "own_delivery";

/**
 * orders has no device_id column (unlike transactions), so
 * checkout/deviceReference.ts's per-device daily sequence doesn't fit —
 * counts today's local orders instead. Under ADR-005's single-tablet
 * assumption that's equivalent; formatted distinctly (ORD- prefix) so it's
 * never mistaken for a receipt device_reference.
 */
export async function nextOrderReference(occurredAt: string): Promise<string> {
  const db = await getDb();
  const dayPrefix = occurredAt.slice(0, 10).replace(/-/g, ""); // YYYYMMDD
  const row = await db.getFirstAsync<{ count: number }>(
    `select count(*) as count from orders where created_at like $dayPrefix`,
    { $dayPrefix: `${occurredAt.slice(0, 10)}%` },
  );
  const sequence = (row?.count ?? 0) + 1;
  return `ORD-${dayPrefix}-${String(sequence).padStart(3, "0")}`;
}

/** A later payment against an existing order's balance — deposit at creation
 * uses createOrder's own initialPayment instead; this is for everything after. */
export async function recordAccountPayment(input: {
  readonly storeId: string;
  readonly orderId: string;
  readonly staffId: string;
  readonly amountCents: number;
  readonly method: "cash" | "card" | "eft" | "account";
  /**
   * The open till session, so cash lands in that shift's drawer count.
   *
   * Without it the money was in the drawer and absent from the cash-up, and
   * the shift closed over by exactly the amount taken.
   */
  readonly shiftId: string | null;
}): Promise<void> {
  const occurredAt = new Date().toISOString();
  // A single independent row against an order that already exists — no sibling
  // rows to stay consistent with, so the plain single-row path is correct here.
  await writeLocal("account_payments", "insert", {
    id: uuidv7(),
    store_id: input.storeId,
    order_id: input.orderId,
    amount_cents: input.amountCents,
    method: input.method,
    shift_id: input.shiftId,
    staff_id: input.staffId,
    occurred_at: occurredAt,
    recorded_at: occurredAt,
  });
}

export interface OrderLineInput {
  /** Either variantId or description must be set — order_lines_desc_ck. */
  readonly variantId: string | null;
  readonly description: string | null;
  readonly qty: number;
  readonly unitPriceCents: number;
}

export interface OrderDeliveryInput {
  readonly provider: DeliveryProvider;
  readonly feeCents: number;
  readonly destinationAddress: string;
}

export interface OrderInitialPaymentInput {
  readonly amountCents: number;
  readonly method: "cash" | "card" | "eft" | "account";
}

export interface CreateOrderInput {
  readonly storeId: string;
  readonly staffId: string;
  readonly customerId: string | null;
  readonly institutionId: string | null;
  readonly type: OrderType;
  /** OQ15: % of quote, admin-configurable, no default — null means not set yet. */
  readonly depositPctBp: number | null;
  /** Copied from institutions.payment_terms_days at creation (OQ14). */
  readonly paymentTermsDays: number | null;
  /** YYYY-MM-DD */
  readonly promisedDate: string | null;
  readonly lines: readonly OrderLineInput[];
  /**
   * Taken off the line subtotal, approved by a manager (OQ26).
   *
   * Kept as its own figure rather than folded into unit prices, so the
   * quotation can show what was given away and the gown keeps saying what it
   * actually costs.
   */
  readonly discountCents?: number;
  readonly delivery?: OrderDeliveryInput;
  /** A deposit collected right now, at the counter, when the order is placed. */
  readonly initialPayment?: OrderInitialPaymentInput;
}

export interface CreateOrderResult {
  readonly orderId: string;
  readonly reference: string;
  readonly occurredAt: string;
}

/**
 * Commits an order: orders + order_lines (+ deliveries for courier orders,
 * + an initial account_payments row when a deposit is taken at counter) — all
 * via writeLocal, mirroring hireCheckout.ts's shape. No stock_movements row
 * is written (OQ16/ADR-003: orders accept oversell, never hold stock) and no
 * transactions/payments row either — account_payments stands alone by design
 * (see the plan's rationale: transaction_id is nullable, there's no 'order'
 * txn_type, and order payments aren't liability-tracked like hire deposits).
 */
export async function createOrder(input: CreateOrderInput): Promise<CreateOrderResult> {
  if (input.delivery && input.delivery.feeCents < MIN_DELIVERY_FEE_CENTS) {
    throw new Error(`Delivery fee must be at least R${(MIN_DELIVERY_FEE_CENTS / 100).toFixed(2)} (OQ13)`);
  }

  const occurredAt = new Date().toISOString();
  const orderId = uuidv7();
  const reference = await nextOrderReference(occurredAt);
  const subtotalCents = input.lines.reduce((sum, line) => sum + line.qty * line.unitPriceCents, 0);
  const discountCents = input.discountCents ?? 0;
  if (discountCents < 0) throw new Error("A discount cannot be negative.");
  if (discountCents > subtotalCents) {
    // Otherwise the order owes the customer money, which is a refund and has
    // nothing to do with a quotation.
    throw new Error("A discount cannot be more than the order itself.");
  }
  // What the customer pays: lines, less the discount, plus any delivery.
  // balance_due_cents is generated from this, so the balance follows.
  const quoteTotalCents = subtotalCents - discountCents + (input.delivery?.feeCents ?? 0);

  // One atomic bundle, parents before children — see writeLocalBatch/ADR-012.
  const writes: BatchedWrite[] = [];

  writes.push({ table: "orders", payload: {
    id: orderId,
    store_id: input.storeId,
    customer_id: input.customerId,
    institution_id: input.institutionId,
    type: input.type,
    status: "quoted",
    reference,
    quote_total_cents: quoteTotalCents,
    discount_cents: discountCents,
    deposit_pct_bp: input.depositPctBp,
    payment_terms_days: input.paymentTermsDays,
    promised_date: input.promisedDate,
    staff_id: input.staffId,
    created_at: occurredAt,
    updated_at: occurredAt,
  } });

  for (const line of input.lines) {
    writes.push({ table: "order_lines", payload: {
      id: uuidv7(),
      store_id: input.storeId,
      order_id: orderId,
      variant_id: line.variantId,
      description: line.description,
      qty: line.qty,
      unit_price_cents: line.unitPriceCents,
      // Copied from the header onto each line deliberately. The header's
      // institution can be corrected later; what a line was quoted for should
      // stay what it was quoted for, and reporting counts lines.
      institution_id: input.institutionId,
      created_at: occurredAt,
    } });
  }

  if (input.delivery) {
    writes.push({ table: "deliveries", payload: {
      id: uuidv7(),
      store_id: input.storeId,
      order_id: orderId,
      provider: input.delivery.provider,
      status: "pending",
      fee_cents: input.delivery.feeCents,
      destination_address: input.delivery.destinationAddress,
      created_at: occurredAt,
    } });
  }

  if (input.initialPayment && input.initialPayment.amountCents > 0) {
    writes.push({ table: "account_payments", payload: {
      id: uuidv7(),
      store_id: input.storeId,
      order_id: orderId,
      amount_cents: input.initialPayment.amountCents,
      method: input.initialPayment.method,
      staff_id: input.staffId,
      occurred_at: occurredAt,
      recorded_at: occurredAt,
    } });
  }

  await writeLocalBatch(writes);

  return { orderId, reference, occurredAt };
}
