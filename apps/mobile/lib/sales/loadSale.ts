import type { PaymentMethod, ReceiptData, SaleStatus } from "@sammys/core";
import type { Db } from "../db/port";

export interface SaleLineDetail {
  readonly id: string;
  readonly productId: string;
  readonly name: string;
  readonly qty: number;
  readonly unitPriceCents: number;
  readonly unitCostCents: number;
  readonly multibuyDiscountCents: number;
  readonly lineDiscountCents: number;
  readonly lineTotalCents: number;
  readonly refundedQty: number;
}

export interface PaymentDetail {
  readonly id: string;
  readonly method: PaymentMethod;
  readonly amountCents: number;
  readonly tenderedCents: number | null;
  readonly changeCents: number | null;
  readonly reference: string | null;
  readonly kind: "payment" | "deposit" | "refund";
  readonly paidAt: string;
}

export interface RefundDetail {
  readonly id: string;
  readonly refundedAt: string;
  readonly reason: string;
  readonly amountCents: number;
  readonly restock: boolean;
}

export interface SaleDetail {
  readonly id: string;
  readonly receiptNo: string;
  readonly soldAt: string;
  readonly status: SaleStatus;
  readonly kind: "sale" | "layby" | "credit";
  readonly dueDate: string | null;
  /** Lay-by handed over or cancelled. */
  readonly closedAt: string | null;
  readonly customerId: string | null;
  readonly customerName: string | null;
  readonly customerPhone: string | null;
  readonly locationNote: string | null;
  readonly subtotalCents: number;
  readonly lineDiscountCents: number;
  readonly cartDiscountCents: number;
  readonly totalCents: number;
  readonly voidReason: string | null;
  readonly lines: readonly SaleLineDetail[];
  readonly payments: readonly PaymentDetail[];
  readonly refunds: readonly RefundDetail[];
}

interface SaleRow {
  id: string;
  receipt_no: string;
  sold_at: string;
  status: SaleStatus;
  kind: "sale" | "layby" | "credit";
  due_date: string | null;
  closed_at: string | null;
  customer_id: string | null;
  customer_name: string | null;
  customer_phone: string | null;
  location_note: string | null;
  subtotal_cents: number;
  line_discount_cents: number;
  cart_discount_cents: number;
  total_cents: number;
  void_reason: string | null;
}

export async function loadSale(db: Db, saleId: string): Promise<SaleDetail | null> {
  const sale = await db.first<SaleRow>(
    `select s.id, s.receipt_no, s.sold_at, s.status, s.kind, s.due_date, s.closed_at, s.customer_id, c.name as customer_name,
            c.phone as customer_phone, s.location_note, s.subtotal_cents, s.line_discount_cents,
            s.cart_discount_cents, s.total_cents, s.void_reason
     from sales s left join customers c on c.id = s.customer_id
     where s.id = $id and s.deleted_at is null`,
    { $id: saleId },
  );
  if (!sale) return null;

  const lines = await db.all<{
    id: string;
    product_id: string;
    product_name: string;
    qty: number;
    unit_price_usd_cents: number;
    unit_cost_usd_cents: number;
    multibuy_discount_cents: number;
    line_discount_cents: number;
    line_total_cents: number;
    refunded_qty: number;
  }>(
    `select l.id, l.product_id, l.product_name, l.qty, l.unit_price_usd_cents, l.unit_cost_usd_cents,
            l.multibuy_discount_cents, l.line_discount_cents, l.line_total_cents,
            coalesce((select sum(rl.qty) from refund_lines rl
                      join refunds r on r.id = rl.refund_id and r.deleted_at is null
                      where rl.sale_line_id = l.id and rl.deleted_at is null), 0) as refunded_qty
     from sale_lines l where l.sale_id = $id and l.deleted_at is null
     order by l.created_at, l.rowid`,
    { $id: saleId },
  );

  const payments = await db.all<{
    id: string;
    method: PaymentMethod;
    amount_cents: number;
    tendered_cents: number | null;
    change_cents: number | null;
    reference: string | null;
    kind: PaymentDetail["kind"];
    paid_at: string;
  }>(
    `select id, method, amount_cents, tendered_cents, change_cents, reference, kind, paid_at
     from payments where sale_id = $id and deleted_at is null order by paid_at, rowid`,
    { $id: saleId },
  );

  const refunds = await db.all<{
    id: string;
    refunded_at: string;
    reason: string;
    amount_cents: number;
    restock: number;
  }>(
    `select id, refunded_at, reason, amount_cents, restock from refunds
     where sale_id = $id and deleted_at is null order by refunded_at, rowid`,
    { $id: saleId },
  );

  return {
    id: sale.id,
    receiptNo: sale.receipt_no,
    soldAt: sale.sold_at,
    status: sale.status,
    kind: sale.kind,
    dueDate: sale.due_date,
    closedAt: sale.closed_at,
    customerId: sale.customer_id,
    customerName: sale.customer_name,
    customerPhone: sale.customer_phone,
    locationNote: sale.location_note,
    subtotalCents: sale.subtotal_cents,
    lineDiscountCents: sale.line_discount_cents,
    cartDiscountCents: sale.cart_discount_cents,
    totalCents: sale.total_cents,
    voidReason: sale.void_reason,
    lines: lines.map((l) => ({
      id: l.id,
      productId: l.product_id,
      name: l.product_name,
      qty: l.qty,
      unitPriceCents: l.unit_price_usd_cents,
      unitCostCents: l.unit_cost_usd_cents,
      multibuyDiscountCents: l.multibuy_discount_cents,
      lineDiscountCents: l.line_discount_cents,
      lineTotalCents: l.line_total_cents,
      refundedQty: l.refunded_qty,
    })),
    payments: payments.map((p) => ({
      id: p.id,
      method: p.method,
      amountCents: p.amount_cents,
      tenderedCents: p.tendered_cents,
      changeCents: p.change_cents,
      reference: p.reference,
      kind: p.kind,
      paidAt: p.paid_at,
    })),
    refunds: refunds.map((r) => ({
      id: r.id,
      refundedAt: r.refunded_at,
      reason: r.reason,
      amountCents: r.amount_cents,
      restock: r.restock === 1,
    })),
  };
}

/** What the customer still owes on this sale: total − refunds − payments (ADR-016). */
export function saleBalance(sale: Pick<SaleDetail, "totalCents" | "payments" | "refunds">): number {
  return (
    sale.totalCents -
    sale.refunds.reduce((s, r) => s + r.amountCents, 0) -
    sale.payments.reduce((s, p) => s + p.amountCents, 0)
  );
}

export interface BusinessDetails {
  readonly name: string;
  readonly tagline: string | null;
  readonly phone: string | null;
  readonly footer: string | null;
}

export async function loadBusiness(db: Db): Promise<BusinessDetails> {
  const row = await db.first<{
    business_name: string;
    tagline: string | null;
    phone: string | null;
    receipt_footer: string | null;
  }>(
    "select business_name, tagline, phone, receipt_footer from settings where deleted_at is null limit 1",
  );
  return {
    name: row?.business_name ?? "Sammy's Boutique",
    tagline: row?.tagline ?? null,
    phone: row?.phone ?? null,
    footer: row?.receipt_footer ?? null,
  };
}

export function toReceiptData(sale: SaleDetail, business: BusinessDetails): ReceiptData {
  return {
    business,
    receiptNo: sale.receiptNo,
    soldAt: sale.soldAt,
    status: sale.status,
    customerName: sale.customerName,
    lines: sale.lines.map((l) => ({
      name: l.name,
      qty: l.qty,
      unitPriceCents: l.unitPriceCents,
      multibuyDiscountCents: l.multibuyDiscountCents,
      lineDiscountCents: l.lineDiscountCents,
      amountCents: l.qty * l.unitPriceCents - l.multibuyDiscountCents - l.lineDiscountCents,
    })),
    subtotalCents: sale.subtotalCents,
    multibuyDiscountCents: sale.lines.reduce((s, l) => s + l.multibuyDiscountCents, 0),
    lineDiscountCents: sale.lineDiscountCents,
    cartDiscountCents: sale.cartDiscountCents,
    totalCents: sale.totalCents,
    payments: sale.payments.map((p) => ({
      method: p.method,
      amountCents: p.amountCents,
      tenderedCents: p.tenderedCents,
      changeCents: p.changeCents,
    })),
    kind: sale.kind,
    balanceCents: saleBalance(sale),
    dueDate: sale.dueDate,
  };
}
