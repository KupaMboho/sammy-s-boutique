/**
 * CSV exports for Sammy's records (sales, sale lines, stock, purchases, expenses).
 *
 * Money is plain decimals ("12.50", "-4.50") so a spreadsheet can add it up.
 * Text cells go through `csvCell`, so a customer name typed as "=HYPERLINK(…)"
 * can't run when the file is opened. Numbers are not escaped: a refund of -4.50
 * must stay a number.
 */

import { csvCell, formatMoneyCell, serialiseCsv } from "./csv";
import { formatRate } from "./fx";
import { type Cents } from "./money";

type Column<T> =
  | { readonly header: string; readonly text: (row: T) => string | null }
  | { readonly header: string; readonly money: (row: T) => Cents | null }
  | { readonly header: string; readonly int: (row: T) => number | null };

function cell<T>(column: Column<T>, row: T): string {
  if ("text" in column) return String(csvCell(column.text(row) ?? ""));
  if ("money" in column) return formatMoneyCell(column.money(row));
  const value = column.int(row);
  return value === null ? "" : String(value);
}

export function toCsv<T>(columns: readonly Column<T>[], rows: readonly T[]): string {
  const headers = columns.map((c) => c.header);
  return serialiseCsv(
    headers,
    rows.map((row) => Object.fromEntries(columns.map((c) => [c.header, cell(c, row)]))),
  );
}

export interface SaleExportRow {
  readonly receiptNo: string;
  /** Harare local "YYYY-MM-DD HH:mm". */
  readonly soldAt: string;
  readonly status: string;
  readonly customer: string | null;
  readonly location: string | null;
  readonly subtotalCents: Cents;
  readonly discountCents: Cents;
  readonly totalCents: Cents;
  readonly refundedCents: Cents;
  /** "Cash 6.00; EcoCash 5.00" */
  readonly payments: string;
}

export const SALE_COLUMNS: readonly Column<SaleExportRow>[] = [
  { header: "receipt", text: (r) => r.receiptNo },
  { header: "date", text: (r) => r.soldAt },
  { header: "status", text: (r) => r.status },
  { header: "customer", text: (r) => r.customer },
  { header: "location", text: (r) => r.location },
  { header: "subtotal_usd", money: (r) => r.subtotalCents },
  { header: "discount_usd", money: (r) => r.discountCents },
  { header: "total_usd", money: (r) => r.totalCents },
  { header: "refunded_usd", money: (r) => r.refundedCents },
  { header: "payments", text: (r) => r.payments },
];

export interface SaleLineExportRow {
  readonly receiptNo: string;
  readonly soldAt: string;
  readonly status: string;
  readonly product: string;
  readonly qty: number;
  readonly unitPriceCents: Cents;
  readonly multibuyDiscountCents: Cents;
  readonly lineDiscountCents: Cents;
  readonly lineTotalCents: Cents;
  readonly unitCostCents: Cents;
  readonly costSource: string;
}

export const SALE_LINE_COLUMNS: readonly Column<SaleLineExportRow>[] = [
  { header: "receipt", text: (r) => r.receiptNo },
  { header: "date", text: (r) => r.soldAt },
  { header: "status", text: (r) => r.status },
  { header: "product", text: (r) => r.product },
  { header: "qty", int: (r) => r.qty },
  { header: "unit_price_usd", money: (r) => r.unitPriceCents },
  { header: "multibuy_discount_usd", money: (r) => r.multibuyDiscountCents },
  { header: "line_discount_usd", money: (r) => r.lineDiscountCents },
  { header: "line_total_usd", money: (r) => r.lineTotalCents },
  { header: "unit_cost_usd", money: (r) => r.unitCostCents },
  { header: "cost_source", text: (r) => r.costSource },
  { header: "profit_usd", money: (r) => r.lineTotalCents - r.qty * r.unitCostCents },
];

export interface StockExportRow {
  readonly product: string;
  readonly variant: string | null;
  readonly category: string | null;
  readonly onHand: number;
  readonly avgCostCents: Cents | null;
  readonly sellPriceCents: Cents | null;
  readonly reorderLevel: number | null;
  readonly needsReview: boolean;
}

export const STOCK_COLUMNS: readonly Column<StockExportRow>[] = [
  { header: "product", text: (r) => r.product },
  { header: "variant", text: (r) => r.variant },
  { header: "category", text: (r) => r.category },
  { header: "on_hand", int: (r) => r.onHand },
  { header: "avg_cost_usd", money: (r) => r.avgCostCents },
  {
    header: "value_at_cost_usd",
    money: (r) => (r.avgCostCents === null ? null : Math.max(0, r.onHand) * r.avgCostCents),
  },
  { header: "sell_price_usd", money: (r) => r.sellPriceCents },
  { header: "reorder_level", int: (r) => r.reorderLevel },
  { header: "needs_checking", text: (r) => (r.needsReview ? "yes" : "no") },
];

export interface PurchaseExportRow {
  readonly purchasedOn: string;
  readonly supplier: string | null;
  readonly status: string;
  readonly zarPerUsdE4: number;
  readonly product: string;
  readonly units: number;
  readonly unitCostZarCents: Cents;
  readonly allocatedExtraZarCents: Cents;
  readonly landedUnitCostUsdCents: Cents;
}

export const PURCHASE_COLUMNS: readonly Column<PurchaseExportRow>[] = [
  { header: "date", text: (r) => r.purchasedOn },
  { header: "supplier", text: (r) => r.supplier },
  { header: "status", text: (r) => r.status },
  { header: "rand_per_usd", text: (r) => formatRate(r.zarPerUsdE4) },
  { header: "product", text: (r) => r.product },
  { header: "units", int: (r) => r.units },
  { header: "unit_cost_zar", money: (r) => r.unitCostZarCents },
  { header: "extra_costs_zar", money: (r) => r.allocatedExtraZarCents },
  { header: "landed_unit_cost_usd", money: (r) => r.landedUnitCostUsdCents },
];

export interface ExpenseExportRow {
  readonly spentOn: string;
  readonly category: string;
  readonly amountCents: Cents;
  readonly method: string | null;
  readonly note: string | null;
}

export const EXPENSE_COLUMNS: readonly Column<ExpenseExportRow>[] = [
  { header: "date", text: (r) => r.spentOn },
  { header: "category", text: (r) => r.category },
  { header: "amount_usd", money: (r) => r.amountCents },
  { header: "paid_with", text: (r) => r.method },
  { header: "note", text: (r) => r.note },
];
