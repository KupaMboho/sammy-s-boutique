import {
  type AccountKind,
  AccountError,
  type PartPaymentEntry,
  type PaymentMethod,
  type SaleStatus,
  accountBalance,
  allocatePayment,
  canCompleteLayby,
  cleanReason,
  planLaybyCancel,
  planPartPayment,
} from "@sammys/core";
import type { Db } from "../db/port";
import { type WriteContext, insertRow, shared, updateRow } from "../db/writeLocal";
import { loadSale, saleBalance } from "../sales/loadSale";

export interface Account {
  readonly saleId: string;
  readonly receiptNo: string;
  readonly kind: AccountKind;
  readonly status: SaleStatus;
  readonly openedAt: string;
  readonly dueDate: string | null;
  readonly customerId: string | null;
  readonly customerName: string | null;
  readonly customerPhone: string | null;
  readonly totalCents: number;
  /** Net of any refunds paid out. */
  readonly paidCents: number;
  readonly refundedCents: number;
  /** total − refunds − paid. Positive: the customer owes Sammy. */
  readonly balanceCents: number;
}

/**
 * Lay-bys and credit sales that aren't voided or cancelled, oldest first. With
 * `openOnly`, only open lay-bys and credit sales with money still owed: the
 * "who owes what" list.
 */
export async function listAccounts(
  db: Db,
  options: { readonly customerId?: string; readonly openOnly?: boolean } = {},
): Promise<Account[]> {
  const rows = await db.all<{
    id: string;
    receipt_no: string;
    kind: AccountKind;
    status: SaleStatus;
    sold_at: string;
    due_date: string | null;
    customer_id: string | null;
    customer_name: string | null;
    customer_phone: string | null;
    total_cents: number;
    paid: number;
    refunded: number;
  }>(
    `select s.id, s.receipt_no, s.kind, s.status, s.sold_at, s.due_date, s.customer_id,
            c.name as customer_name, c.phone as customer_phone, s.total_cents,
            coalesce((select sum(p.amount_cents) from payments p
                      where p.sale_id = s.id and p.deleted_at is null), 0) as paid,
            coalesce((select sum(r.amount_cents) from refunds r
                      where r.sale_id = s.id and r.deleted_at is null), 0) as refunded
     from sales s left join customers c on c.id = s.customer_id
     where s.deleted_at is null and s.kind in ('layby','credit')
       and s.status not in ('voided','cancelled')
       and ($customer is null or s.customer_id = $customer)
     order by s.sold_at, s.id`,
    { $customer: options.customerId ?? null },
  );
  const accounts = rows.map((r) => ({
    saleId: r.id,
    receiptNo: r.receipt_no,
    kind: r.kind,
    status: r.status,
    openedAt: r.sold_at,
    dueDate: r.due_date,
    customerId: r.customer_id,
    customerName: r.customer_name,
    customerPhone: r.customer_phone,
    totalCents: r.total_cents,
    paidCents: r.paid,
    refundedCents: r.refunded,
    balanceCents: accountBalance({
      totalCents: r.total_cents,
      refundedCents: r.refunded,
      paidCents: r.paid,
    }),
  }));
  if (!options.openOnly) return accounts;
  return accounts.filter((a) => (a.kind === "layby" ? a.status === "open" : a.balanceCents > 0));
}

function paymentKind(kind: string): "deposit" | "payment" {
  return kind === "layby" ? "deposit" : "payment";
}

/**
 * A part-payment on one lay-by or credit sale. One row per method; together they
 * may not exceed what's owed (overpayment guard).
 */
export async function recordPayment(
  db: Db,
  ctx: WriteContext,
  saleId: string,
  entries: readonly PartPaymentEntry[],
): Promise<number> {
  let total = 0;
  await db.transaction(async () => {
    const sale = await loadSale(db, saleId);
    if (!sale || sale.kind === "sale") throw new AccountError("Not a lay-by or credit sale");
    if (sale.kind === "layby" && sale.status !== "open") {
      throw new AccountError("This lay-by is closed");
    }
    if (sale.status === "voided") throw new AccountError("This sale was voided");
    const payments = planPartPayment(saleBalance(sale), entries);
    if (payments.length === 0) throw new AccountError("Enter how much they paid");
    for (const p of payments) {
      total += p.amountCents;
      await insertRow(db, ctx, "payments", {
        id: ctx.newId(),
        ...shared(ctx),
        sale_id: saleId,
        paid_at: ctx.now,
        method: p.method,
        amount_cents: p.amountCents,
        tendered_cents: null,
        change_cents: null,
        reference: p.reference,
        kind: paymentKind(sale.kind),
      });
    }
  });
  return total;
}

/**
 * One payment from a customer, spread over what they owe, oldest first. Returns
 * how much went to each sale.
 */
export async function recordCustomerPayment(
  db: Db,
  ctx: WriteContext,
  customerId: string,
  payment: {
    readonly method: PaymentMethod;
    readonly amountCents: number;
    readonly reference?: string | null;
  },
): Promise<{ readonly saleId: string; readonly amountCents: number }[]> {
  let applied: { saleId: string; amountCents: number }[] = [];
  await db.transaction(async () => {
    const open = await listAccounts(db, { customerId, openOnly: true });
    applied = allocatePayment(
      open.map((a) => ({ saleId: a.saleId, openedAt: a.openedAt, balanceCents: a.balanceCents })),
      payment.amountCents,
    );
    for (const a of applied) {
      const account = open.find((o) => o.saleId === a.saleId)!;
      await insertRow(db, ctx, "payments", {
        id: ctx.newId(),
        ...shared(ctx),
        sale_id: a.saleId,
        paid_at: ctx.now,
        method: payment.method,
        amount_cents: a.amountCents,
        tendered_cents: null,
        change_cents: null,
        reference: payment.reference?.trim() || null,
        kind: paymentKind(account.kind),
      });
    }
  });
  return applied;
}

/**
 * Hands a paid-up lay-by over: the reservation is released and the goods leave
 * as a sale, at the cost snapshotted when the lay-by was opened. It counts as a
 * sale today (`closed_at`, ADR-016).
 */
export async function completeLayby(db: Db, ctx: WriteContext, saleId: string): Promise<void> {
  await db.transaction(async () => {
    const sale = await loadSale(db, saleId);
    if (!sale || sale.kind !== "layby" || sale.status !== "open") {
      throw new AccountError("This lay-by isn't open");
    }
    if (!canCompleteLayby(saleBalance(sale))) {
      throw new AccountError("It isn't paid in full yet");
    }
    for (const line of sale.lines) {
      await insertRow(db, ctx, "stock_movements", {
        id: ctx.newId(),
        ...shared(ctx),
        product_id: line.productId,
        occurred_at: ctx.now,
        qty: line.qty,
        type: "layby_release",
        unit_cost_usd_cents: null,
        ref_table: "sale_lines",
        ref_id: line.id,
        reason: "Lay-by handed over",
      });
      await insertRow(db, ctx, "stock_movements", {
        id: ctx.newId(),
        ...shared(ctx),
        product_id: line.productId,
        occurred_at: ctx.now,
        qty: -line.qty,
        type: "sale",
        unit_cost_usd_cents: line.unitCostCents,
        ref_table: "sale_lines",
        ref_id: line.id,
        reason: null,
      });
    }
    await updateRow(db, ctx, "sales", saleId, { status: "completed", closed_at: ctx.now });
  });
}

/**
 * Cancels an open lay-by: the goods go back on the shelf and Sammy gives back as
 * much of what was paid as she decides (OQ15). What she keeps is income on the
 * day of cancelling (ADR-016).
 */
export async function cancelLayby(
  db: Db,
  ctx: WriteContext,
  saleId: string,
  input: { readonly reason: string; readonly refundCents: number; readonly method: PaymentMethod },
): Promise<{ readonly refundCents: number; readonly keptCents: number }> {
  const reason = cleanReason(input.reason);
  if (!reason) throw new AccountError("Say why the lay-by is cancelled");
  let result = { refundCents: 0, keptCents: 0 };
  await db.transaction(async () => {
    const sale = await loadSale(db, saleId);
    if (!sale || sale.kind !== "layby" || sale.status !== "open") {
      throw new AccountError("This lay-by isn't open");
    }
    const paid = sale.payments.reduce((s, p) => s + p.amountCents, 0);
    result = planLaybyCancel(paid, input.refundCents);
    for (const line of sale.lines) {
      await insertRow(db, ctx, "stock_movements", {
        id: ctx.newId(),
        ...shared(ctx),
        product_id: line.productId,
        occurred_at: ctx.now,
        qty: line.qty,
        type: "layby_release",
        unit_cost_usd_cents: null,
        ref_table: "sale_lines",
        ref_id: line.id,
        reason: "Lay-by cancelled",
      });
    }
    if (result.refundCents > 0) {
      await insertRow(db, ctx, "payments", {
        id: ctx.newId(),
        ...shared(ctx),
        sale_id: saleId,
        paid_at: ctx.now,
        method: input.method,
        amount_cents: -result.refundCents,
        tendered_cents: null,
        change_cents: null,
        reference: `Lay-by cancelled: ${reason}`,
        kind: "refund",
      });
    }
    await updateRow(db, ctx, "sales", saleId, {
      status: "cancelled",
      void_reason: reason,
      closed_at: ctx.now,
    });
  });
  return result;
}
