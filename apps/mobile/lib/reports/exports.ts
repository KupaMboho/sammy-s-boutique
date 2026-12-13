import {
  EXPENSE_CATEGORY_LABELS,
  EXPENSE_COLUMNS,
  type ExpenseCategory,
  PAYMENT_METHOD_LABELS,
  PURCHASE_COLUMNS,
  type PaymentMethod,
  type Period,
  type ReportMeta,
  SALE_COLUMNS,
  SALE_LINE_COLUMNS,
  SALE_STATUS_LABELS,
  STOCK_COLUMNS,
  type SaleStatus,
  calendarMonth,
  formatCents,
  formatMonth,
  formatReceiptDate,
  inPeriod,
  reportHtml,
  slowMovers,
  toCsv,
  utcWindow,
} from "@sammys/core";
import type { Db } from "../db/port";
import { loadBusiness } from "../sales/loadSale";
import { loadOutstanding, loadReport, loadStockProducts } from "./loadReport";

export const EXPORT_DATASETS = ["sales", "lines", "stock", "purchases", "expenses"] as const;
export type ExportDataset = (typeof EXPORT_DATASETS)[number];

export const EXPORT_LABELS: Record<ExportDataset, string> = {
  sales: "Sales",
  lines: "Items sold",
  stock: "Stock on hand",
  purchases: "Stock purchases",
  expenses: "Expenses",
};

/** Slow movers in the monthly report: not sold in this many days. */
export const REPORT_SLOW_DAYS = 30;

/** "2026-12-05 23:30" in Harare time, which a spreadsheet reads as a date. */
function localStamp(iso: string): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Africa/Harare",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).formatToParts(new Date(iso));
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? "";
  return `${get("year")}-${get("month")}-${get("day")} ${get("hour")}:${get("minute")}`;
}

/**
 * One dataset as CSV text. Sales, items and purchases are limited to the period;
 * stock is as of now; expenses by their date.
 */
export async function exportCsv(db: Db, dataset: ExportDataset, period: Period): Promise<string> {
  const w = utcWindow(period);
  const p = { $from: w.fromIso, $to: w.toIso };

  if (dataset === "sales") {
    const rows = await db.all<{
      receipt_no: string;
      sold_at: string;
      status: SaleStatus;
      customer: string | null;
      location_note: string | null;
      subtotal_cents: number;
      line_discount_cents: number;
      cart_discount_cents: number;
      total_cents: number;
      refunded: number;
      id: string;
    }>(
      `select s.id, s.receipt_no, s.sold_at, s.status, c.name as customer, s.location_note,
              s.subtotal_cents, s.line_discount_cents, s.cart_discount_cents, s.total_cents,
              coalesce((select sum(r.amount_cents) from refunds r
                        where r.sale_id = s.id and r.deleted_at is null), 0) as refunded
       from sales s left join customers c on c.id = s.customer_id
       where s.deleted_at is null and s.sold_at >= $from and s.sold_at < $to
       order by s.sold_at`,
      p,
    );
    const pays = await db.all<{ sale_id: string; method: PaymentMethod; amount: number }>(
      `select sale_id, method, sum(amount_cents) as amount from payments
       where deleted_at is null and kind != 'refund'
         and sale_id in (select id from sales where sold_at >= $from and sold_at < $to)
       group by sale_id, method order by sale_id, method`,
      p,
    );
    const bySale = new Map<string, string[]>();
    for (const x of pays) {
      const list = bySale.get(x.sale_id) ?? [];
      list.push(`${PAYMENT_METHOD_LABELS[x.method]} ${formatCents(x.amount)}`);
      bySale.set(x.sale_id, list);
    }
    return toCsv(
      SALE_COLUMNS,
      rows
        .filter((r) => inPeriod(r.sold_at, period))
        .map((r) => ({
          receiptNo: r.receipt_no,
          soldAt: localStamp(r.sold_at),
          status: SALE_STATUS_LABELS[r.status],
          customer: r.customer,
          location: r.location_note,
          subtotalCents: r.subtotal_cents,
          discountCents: r.line_discount_cents + r.cart_discount_cents,
          totalCents: r.total_cents,
          refundedCents: r.refunded,
          payments: (bySale.get(r.id) ?? []).join("; "),
        })),
    );
  }

  if (dataset === "lines") {
    const rows = await db.all<{
      receipt_no: string;
      sold_at: string;
      status: SaleStatus;
      product_name: string;
      qty: number;
      unit_price_usd_cents: number;
      multibuy_discount_cents: number;
      line_discount_cents: number;
      line_total_cents: number;
      unit_cost_usd_cents: number;
      cost_source: string;
    }>(
      `select s.receipt_no, s.sold_at, s.status, l.product_name, l.qty, l.unit_price_usd_cents,
              l.multibuy_discount_cents, l.line_discount_cents, l.line_total_cents,
              l.unit_cost_usd_cents, l.cost_source
       from sale_lines l join sales s on s.id = l.sale_id
       where l.deleted_at is null and s.deleted_at is null and s.sold_at >= $from and s.sold_at < $to
       order by s.sold_at, l.rowid`,
      p,
    );
    return toCsv(
      SALE_LINE_COLUMNS,
      rows
        .filter((r) => inPeriod(r.sold_at, period))
        .map((r) => ({
          receiptNo: r.receipt_no,
          soldAt: localStamp(r.sold_at),
          status: SALE_STATUS_LABELS[r.status],
          product: r.product_name,
          qty: r.qty,
          unitPriceCents: r.unit_price_usd_cents,
          multibuyDiscountCents: r.multibuy_discount_cents,
          lineDiscountCents: r.line_discount_cents,
          lineTotalCents: r.line_total_cents,
          unitCostCents: r.unit_cost_usd_cents,
          costSource: r.cost_source,
        })),
    );
  }

  if (dataset === "stock") {
    const rows = await db.all<{
      name: string;
      variant: string | null;
      category: string | null;
      on_hand: number;
      avg: number | null;
      price: number | null;
      reorder_level: number | null;
      needs_review: number;
    }>(
      `select p.name, p.variant, c.name as category, p.avg_cost_usd_cents as avg,
              p.sell_price_usd_cents as price, p.reorder_level, p.needs_review,
              coalesce((select sum(m.qty) from stock_movements m
                        where m.product_id = p.id and m.deleted_at is null), 0) as on_hand
       from products p left join categories c on c.id = p.category_id
       where p.deleted_at is null
       order by coalesce(c.sort_order, 999), p.name collate nocase`,
    );
    return toCsv(
      STOCK_COLUMNS,
      rows.map((r) => ({
        product: r.name,
        variant: r.variant,
        category: r.category,
        onHand: r.on_hand,
        avgCostCents: r.avg,
        sellPriceCents: r.price,
        reorderLevel: r.reorder_level,
        needsReview: r.needs_review === 1,
      })),
    );
  }

  if (dataset === "purchases") {
    const rows = await db.all<{
      purchased_on: string;
      supplier: string | null;
      status: string;
      rate: number;
      product: string | null;
      units: number;
      unit_cost_zar_cents: number;
      allocated_extra_zar_cents: number;
      landed_unit_cost_usd_cents: number;
    }>(
      `select pu.purchased_on, s.name as supplier, pu.status, pu.zar_per_usd_e4 as rate,
              pr.name as product, l.units, l.unit_cost_zar_cents, l.allocated_extra_zar_cents,
              l.landed_unit_cost_usd_cents
       from purchase_lines l
       join purchases pu on pu.id = l.purchase_id
       left join suppliers s on s.id = pu.supplier_id
       left join products pr on pr.id = l.product_id
       where l.deleted_at is null and pu.deleted_at is null
         and pu.purchased_on >= $fromDate and pu.purchased_on <= $toDate
       order by pu.purchased_on, l.rowid`,
      { $fromDate: period.from, $toDate: period.to },
    );
    return toCsv(
      PURCHASE_COLUMNS,
      rows.map((r) => ({
        purchasedOn: r.purchased_on,
        supplier: r.supplier,
        status: r.status,
        zarPerUsdE4: r.rate,
        product: r.product ?? "(deleted product)",
        units: r.units,
        unitCostZarCents: r.unit_cost_zar_cents,
        allocatedExtraZarCents: r.allocated_extra_zar_cents,
        landedUnitCostUsdCents: r.landed_unit_cost_usd_cents,
      })),
    );
  }

  const rows = await db.all<{
    spent_on: string;
    category: ExpenseCategory;
    amount_usd_cents: number;
    method: string | null;
    note: string | null;
  }>(
    `select spent_on, category, amount_usd_cents, method, note from expenses
     where deleted_at is null and spent_on >= $fromDate and spent_on <= $toDate
     order by spent_on, created_at`,
    { $fromDate: period.from, $toDate: period.to },
  );
  return toCsv(
    EXPENSE_COLUMNS,
    rows.map((r) => ({
      spentOn: r.spent_on,
      category: EXPENSE_CATEGORY_LABELS[r.category],
      amountCents: r.amount_usd_cents,
      method: r.method,
      note: r.note,
    })),
  );
}

/** The monthly report page for the calendar month containing `date`. */
export async function monthlyReportHtml(
  db: Db,
  date: string,
  today: string,
  now: string,
): Promise<{ html: string; title: string }> {
  const period = calendarMonth(date);
  const [report, business, stock, outstanding] = await Promise.all([
    loadReport(db, period),
    loadBusiness(db),
    loadStockProducts(db),
    loadOutstanding(db),
  ]);
  const title = formatMonth(period.from);
  const meta: ReportMeta = {
    businessName: business.name,
    title,
    generatedAt: formatReceiptDate(now),
    // Stock is as of today, whichever month the report covers.
    slowMovers: slowMovers(stock, today, REPORT_SLOW_DAYS),
    slowMoverDays: REPORT_SLOW_DAYS,
    outstanding,
  };
  return { html: reportHtml(report, meta), title };
}
