import type { BankAccount } from "@sammys/core";
import { projectOrderDepositPaid } from "@sammys/core";
import { getDb } from "../db";

export interface OrderSummary {
  readonly id: string;
  readonly reference: string;
  readonly type: string;
  readonly status: string;
  readonly customerId: string | null;
  readonly promisedDate: string | null;
}

interface OrderRow {
  id: string;
  reference: string;
  type: string;
  status: string;
  customer_id: string | null;
  promised_date: string | null;
}

/** Orders this customer has open — never 'completed' or 'cancelled'. */
export async function loadOrdersForCustomer(customerId: string): Promise<readonly OrderSummary[]> {
  const db = await getDb();
  const rows = await db.getAllAsync<OrderRow>(
    `select id, reference, type, status, customer_id, promised_date from orders
     where customer_id = $customerId and status not in ('completed', 'cancelled')
     order by created_at desc`,
    { $customerId: customerId },
  );
  return rows.map((row) => ({
    id: row.id,
    reference: row.reference,
    type: row.type,
    status: row.status,
    customerId: row.customer_id,
    promisedDate: row.promised_date,
  }));
}

export interface OrderDetail {
  readonly id: string;
  readonly reference: string;
  readonly type: string;
  readonly status: string;
  readonly quoteTotalCents: number;
  /** Who the lay-buy is for — the sale raised at collection belongs to them. */
  readonly customerId: string | null;
  /**
   * The lines before the discount comes off and delivery goes on.
   *
   * Derived here rather than stored: quote_total_cents is what the customer
   * pays, and the delivery fee lives on the deliveries row, so the subtotal is
   * the one figure that can always be worked back out.
   */
  readonly subtotalCents: number;
  readonly discountCents: number;
  readonly deliveryCents: number;
  /** Projected (synced row + local unsynced payments), not the raw synced-only column. */
  readonly depositPaidCents: number;
  readonly balanceDueCents: number;
  readonly promisedDate: string | null;
  /** Non-null means invoiced on account (OQ14) — goods may leave with a balance. */
  readonly paymentTermsDays: number | null;
}

interface OrderDetailRow {
  id: string;
  reference: string;
  type: string;
  status: string;
  payment_terms_days: number | null;
  quote_total_cents: number;
  discount_cents: number;
  customer_id: string | null;
  deposit_paid_cents: number;
  promised_date: string | null;
}

/**
 * deposit_paid_cents/balance_due_cents are server-trigger-derived from
 * account_payments, never locally UPDATEd directly — the same "derive, don't
 * mutate" treatment hire_lines already gets via projectHireLineOutstanding.
 */
export async function loadOrderDetail(orderId: string): Promise<OrderDetail | null> {
  const db = await getDb();
  const row = await db.getFirstAsync<OrderDetailRow>(
    `select id, reference, type, status, quote_total_cents, discount_cents, customer_id, deposit_paid_cents,
            promised_date, payment_terms_days
       from orders where id = $id`,
    { $id: orderId },
  );
  if (!row) return null;

  const unsynced = await db.getAllAsync<{ order_id: string; amount_cents: number }>(
    `select ap.order_id, ap.amount_cents
     from account_payments ap
     join _outbox o on o."table" = 'account_payments' and o.row_id = ap.id
     where o.status != 'synced' and ap.order_id = $orderId`,
    { $orderId: orderId },
  );

  const projected = projectOrderDepositPaid(
    { id: row.id, quoteTotalCents: row.quote_total_cents, depositPaidCents: row.deposit_paid_cents },
    unsynced.map((u) => ({ orderId: u.order_id, amountCents: u.amount_cents })),
  );

  // The fee lives on the deliveries row, which is the one place it lives —
  // reading it back rather than storing a copy on the order keeps the two from
  // disagreeing.
  const deliveryRow = await db.getFirstAsync<{ fee_cents: number }>(
    `select fee_cents from deliveries where order_id = $id limit 1`,
    { $id: orderId },
  );
  const deliveryCents = deliveryRow?.fee_cents ?? 0;

  return {
    id: row.id,
    reference: row.reference,
    type: row.type,
    status: row.status,
    quoteTotalCents: row.quote_total_cents,
    customerId: row.customer_id,
    discountCents: row.discount_cents ?? 0,
    deliveryCents,
    // quote_total = subtotal - discount + delivery, so the subtotal is what is
    // left when the two adjustments are undone.
    subtotalCents: row.quote_total_cents + (row.discount_cents ?? 0) - deliveryCents,
    depositPaidCents: projected.depositPaidCents,
    balanceDueCents: projected.balanceDueCents,
    paymentTermsDays: row.payment_terms_days,
    promisedDate: row.promised_date,
  };
}

/** What a quotation or invoice needs, beyond the order's own totals. */
export interface OrderDocumentContext {
  readonly customerName: string;
  readonly customerPhone: string | null;
  readonly institution: string | null;
  readonly lines: readonly {
    description: string;
    qty: number;
    unitPriceCents: number;
    lineTotalCents: number;
  }[];
}

/**
 * Reads the order's items and who it is for, from local SQLite — so a
 * quotation can be printed at the counter with the network down, exactly like a
 * receipt. Falls back to a variant's own description when a line has none,
 * rather than printing a blank row a customer cannot identify.
 */
export async function loadOrderDocumentContext(orderId: string): Promise<OrderDocumentContext> {
  const db = await getDb();

  const order = await db.getFirstAsync<{ customer_id: string | null; institution_id: string | null }>(
    `select customer_id, institution_id from orders where id = $id`,
    { $id: orderId },
  );

  const customer = order?.customer_id
    ? await db.getFirstAsync<{ full_name: string; phone: string }>(
        `select full_name, phone from customers where id = $id`,
        { $id: order.customer_id },
      )
    : null;

  const institution = order?.institution_id
    ? await db.getFirstAsync<{ name: string }>(`select name from institutions where id = $id`, {
        $id: order.institution_id,
      })
    : null;

  const rows = await db.getAllAsync<{
    description: string | null;
    qty: number;
    unit_price_cents: number;
    line_total_cents: number | null;
    product_name: string | null;
    size: string | null;
    type: string | null;
    academic_level: string | null;
    colour: string | null;
    fabric: string | null;
  }>(
    `select l.description, l.qty, l.unit_price_cents, l.line_total_cents,
            p.name as product_name, v.size, v.type, v.academic_level, v.colour, v.fabric
     from order_lines l
     left join product_variants v on v.id = l.variant_id
     left join products p on p.id = v.product_id
     where l.order_id = $id`,
    { $id: orderId },
  );

  return {
    customerName: customer?.full_name ?? institution?.name ?? "Customer",
    customerPhone: customer?.phone ?? null,
    institution: institution?.name ?? null,
    lines: rows.map((row) => ({
      description:
        row.description ??
        [row.product_name, row.size, row.type, row.academic_level, row.colour, row.fabric]
          .filter(Boolean)
          .join(" · ") ??
        "Item",
      qty: row.qty,
      unitPriceCents: row.unit_price_cents,
      // line_total_cents is nullable on the local table; the product is the
      // honest fallback rather than printing a zero next to a real quantity.
      lineTotalCents: row.line_total_cents ?? row.unit_price_cents * row.qty,
    })),
  };
}


export interface LayBuyLine {
  readonly id: string;
  readonly variantId: string | null;
  readonly description: string;
  readonly qty: number;
  readonly unitPriceCents: number;
}

/**
 * The lines of a lay-buy, with their ids, so one can be swapped for another.
 *
 * Separate from loadOrderDocumentContext, which shapes lines for a printed
 * document and has no reason to carry a primary key around.
 */
export async function loadLayBuyLines(orderId: string): Promise<readonly LayBuyLine[]> {
  const db = await getDb();
  const rows = await db.getAllAsync<{
    id: string;
    variant_id: string | null;
    description: string | null;
    qty: number;
    unit_price_cents: number;
  }>(
    `select id, variant_id, description, qty, unit_price_cents
     from order_lines where order_id = $id order by rowid`,
    { $id: orderId },
  );
  return rows.map((row) => ({
    id: row.id,
    variantId: row.variant_id,
    description: row.description ?? "",
    qty: row.qty,
    unitPriceCents: row.unit_price_cents,
  }));
}

/**
 * The accounts a branch takes payment into, in the order it wants them read.
 *
 * Read from the local table so a quotation produced with the network down
 * still tells the customer where to pay. Retired accounts are left out: a
 * branch that has changed bank must stop handing out the old number, even
 * though the row stays to explain payments that already landed.
 */
export async function loadBankAccounts(storeId: string): Promise<readonly BankAccount[]> {
  const db = await getDb();
  const rows = await db.getAllAsync<{
    bank_name: string;
    account_name: string;
    account_number: string;
    branch_code: string;
    account_type: string | null;
  }>(
    `select bank_name, account_name, account_number, branch_code, account_type
       from bank_accounts
      where store_id = $storeId and is_active = 1
      order by sort_order, created_at`,
    { $storeId: storeId },
  );
  return rows.map((row) => ({
    bankName: row.bank_name,
    accountName: row.account_name,
    accountNumber: row.account_number,
    branchCode: row.branch_code,
    accountType: row.account_type,
  }));
}
