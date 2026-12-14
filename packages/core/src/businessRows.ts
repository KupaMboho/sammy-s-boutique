/**
 * Report inputs from plain rows (ADR-018). The phone selects a report's rows with
 * SQL (apps/mobile/lib/reports/loadReport.ts); the admin website has the same rows
 * as arrays, fetched from Supabase and converted to the device shape
 * (@sammys/sync fromRemoteRow). These functions make the same selection the SQL
 * makes, so both hand `buildReport` identical input. A parity test in
 * apps/mobile/test/businessRows.test.ts runs both on the same data.
 *
 * Rows use the database's own column names. Timestamps are ISO-8601 UTC text and
 * flags are 0/1, exactly as on the device.
 */

import { accountBalance } from "./accounts";
import { PAYMENT_METHODS, type PaymentMethod } from "./payments";
import type { Period } from "./period";
import { utcWindow } from "./period";
import {
  type CostSource,
  LOSS_MOVEMENT_TYPES,
  type OutstandingTotals,
  type ReportInput,
  type SaleKind,
  type StockProduct,
  outstandingBalances,
} from "./reports";
import type { SaleStatus } from "./sales";
import {
  type LedgerMovement,
  type MovementType,
  averageCost,
  stockOnHand,
  stockReserved,
} from "./stock";

interface Shared {
  readonly id: string;
  readonly deleted_at: string | null;
}

export interface SaleRow extends Shared {
  readonly receipt_no: string;
  readonly sold_at: string;
  readonly closed_at: string | null;
  readonly kind: SaleKind;
  readonly status: SaleStatus;
  readonly total_cents: number;
  readonly customer_id: string | null;
}

export interface SaleLineRow extends Shared {
  readonly sale_id: string;
  readonly product_id: string;
  readonly product_name: string;
  readonly qty: number;
  readonly unit_cost_usd_cents: number;
  readonly line_total_cents: number;
  readonly cost_source: CostSource;
}

export interface PaymentRow extends Shared {
  readonly sale_id: string;
  readonly paid_at: string;
  readonly method: PaymentMethod;
  readonly amount_cents: number;
  readonly kind: "payment" | "deposit" | "refund";
}

export interface RefundRow extends Shared {
  readonly sale_id: string;
  readonly refunded_at: string;
  readonly amount_cents: number;
  readonly restock: number;
}

export interface RefundLineRow extends Shared {
  readonly refund_id: string;
  readonly sale_line_id: string;
  readonly qty: number;
  readonly amount_cents: number;
}

export interface ExpenseRow extends Shared {
  readonly spent_on: string;
  readonly amount_usd_cents: number;
}

export interface MovementRow extends Shared {
  readonly product_id: string;
  readonly occurred_at: string;
  readonly type: MovementType;
  readonly qty: number;
  readonly unit_cost_usd_cents: number | null;
}

export interface ProductRow extends Shared {
  readonly name: string;
  readonly variant: string | null;
  readonly category_id: string | null;
}

export interface NamedRow extends Shared {
  readonly name: string;
}

export interface BusinessRows {
  readonly sales: readonly SaleRow[];
  readonly saleLines: readonly SaleLineRow[];
  readonly payments: readonly PaymentRow[];
  readonly refunds: readonly RefundRow[];
  readonly refundLines: readonly RefundLineRow[];
  readonly expenses: readonly ExpenseRow[];
  readonly movements: readonly MovementRow[];
  readonly products: readonly ProductRow[];
  readonly categories: readonly NamedRow[];
  readonly customers: readonly NamedRow[];
}

const live = <T extends Shared>(rows: readonly T[]) => rows.filter((r) => r.deleted_at === null);

/** When a sale counts (ADR-016): a lay-by when handed over or cancelled, others when sold. */
export function countsAt(sale: Pick<SaleRow, "kind" | "sold_at" | "closed_at">): string {
  return sale.kind === "layby" ? (sale.closed_at ?? sale.sold_at) : sale.sold_at;
}

/** The same rows loadReport selects, for `buildReport`. */
export function reportInputFromRows(rows: BusinessRows, period: Period): ReportInput {
  const { fromIso, toIso } = utcWindow(period);
  const inWindow = (iso: string) => iso >= fromIso && iso < toIso;

  const refunds = live(rows.refunds).filter((r) => inWindow(r.refunded_at));
  const refundIds = new Set(refunds.map((r) => r.id));
  const refundedSaleIds = new Set(refunds.map((r) => r.sale_id));

  const sales = live(rows.sales).filter((s) => inWindow(countsAt(s)) || refundedSaleIds.has(s.id));
  const saleIds = new Set(sales.map((s) => s.id));

  const customers = new Map(rows.customers.map((c) => [c.id, c.name]));
  const categories = new Map(rows.categories.map((c) => [c.id, c.name]));
  const productCategory = new Map(rows.products.map((p) => [p.id, p.category_id]));
  const paidBySale = new Map<string, number>();
  for (const p of live(rows.payments)) {
    paidBySale.set(p.sale_id, (paidBySale.get(p.sale_id) ?? 0) + p.amount_cents);
  }

  return {
    sales: sales.map((s) => ({
      id: s.id,
      soldAt: countsAt(s),
      kind: s.kind,
      status: s.status,
      totalCents: s.total_cents,
      customerId: s.customer_id,
      customerName: s.customer_id ? (customers.get(s.customer_id) ?? null) : null,
      keptCents: s.kind === "layby" && s.status === "cancelled" ? (paidBySale.get(s.id) ?? 0) : 0,
    })),
    lines: live(rows.saleLines)
      .filter((l) => saleIds.has(l.sale_id))
      .map((l) => {
        const categoryId = productCategory.get(l.product_id) ?? null;
        return {
          id: l.id,
          saleId: l.sale_id,
          productId: l.product_id,
          productName: l.product_name,
          categoryName: categoryId ? (categories.get(categoryId) ?? null) : null,
          qty: l.qty,
          unitCostCents: l.unit_cost_usd_cents,
          lineTotalCents: l.line_total_cents,
          costSource: l.cost_source,
        };
      }),
    payments: live(rows.payments)
      .filter((p) => inWindow(p.paid_at))
      .map((p) => ({
        saleId: p.sale_id,
        paidAt: p.paid_at,
        method: p.method,
        amountCents: p.amount_cents,
        kind: p.kind,
      })),
    refunds: refunds.map((r) => ({
      id: r.id,
      saleId: r.sale_id,
      refundedAt: r.refunded_at,
      amountCents: r.amount_cents,
      restock: r.restock === 1,
    })),
    refundLines: live(rows.refundLines)
      .filter((r) => refundIds.has(r.refund_id))
      .map((r) => ({
        refundId: r.refund_id,
        saleLineId: r.sale_line_id,
        qty: r.qty,
        amountCents: r.amount_cents,
      })),
    expenses: live(rows.expenses)
      .filter((e) => e.spent_on >= period.from && e.spent_on <= period.to)
      .map((e) => ({ spentOn: e.spent_on, amountUsdCents: e.amount_usd_cents })),
    movements: live(rows.movements)
      .filter(
        (m) =>
          inWindow(m.occurred_at) && (LOSS_MOVEMENT_TYPES as readonly string[]).includes(m.type),
      )
      .map((m) => ({
        occurredAt: m.occurred_at,
        type: m.type,
        qty: m.qty,
        unitCostCents: m.unit_cost_usd_cents,
      })),
  };
}

export interface ProductStock {
  readonly onHand: number;
  readonly reserved: number;
  readonly available: number;
  /** Weighted average from the ledger (ADR-011); null until costed stock arrives. */
  readonly avgCostCents: number | null;
}

/** Stock and average cost per product, from the ledger alone (rule 4). */
export function stockByProduct(movements: readonly MovementRow[]): Map<string, ProductStock> {
  const ledgers = new Map<string, LedgerMovement[]>();
  for (const m of live(movements)) {
    const ledger = ledgers.get(m.product_id) ?? [];
    ledger.push({
      id: m.id,
      occurredAt: m.occurred_at,
      qty: m.qty,
      type: m.type,
      unitCostUsdCents: m.unit_cost_usd_cents,
    });
    ledgers.set(m.product_id, ledger);
  }
  const out = new Map<string, ProductStock>();
  for (const [productId, ledger] of ledgers) {
    const onHand = stockOnHand(ledger);
    const reserved = stockReserved(ledger);
    out.set(productId, {
      onHand,
      reserved,
      available: onHand - reserved,
      avgCostCents: averageCost(ledger),
    });
  }
  return out;
}

const NO_STOCK: ProductStock = { onHand: 0, reserved: 0, available: 0, avgCostCents: null };

export function stockFor(
  stock: ReadonlyMap<string, ProductStock>,
  productId: string,
): ProductStock {
  return stock.get(productId) ?? NO_STOCK;
}

/** Slow-mover input: stock, average cost and last counted sale per product. */
export function stockProductsFromRows(rows: BusinessRows): StockProduct[] {
  const stock = stockByProduct(rows.movements);
  const sales = new Map(live(rows.sales).map((s) => [s.id, s]));
  const lastSold = new Map<string, string>();
  for (const line of live(rows.saleLines)) {
    const sale = sales.get(line.sale_id);
    if (!sale || ["voided", "cancelled", "open"].includes(sale.status)) continue;
    const at = countsAt(sale);
    const previous = lastSold.get(line.product_id);
    if (!previous || at > previous) lastSold.set(line.product_id, at);
  }
  return live(rows.products).map((p) => {
    const s = stockFor(stock, p.id);
    return {
      productId: p.id,
      name: p.variant ? `${p.name} (${p.variant})` : p.name,
      onHand: s.onHand,
      avgCostCents: s.avgCostCents,
      lastSoldAt: lastSold.get(p.id) ?? null,
    };
  });
}

/** What customers still owe on credit sales and open lay-bys. */
export function outstandingFromRows(rows: BusinessRows): OutstandingTotals {
  const refunded = new Map<string, number>();
  for (const r of live(rows.refunds)) {
    refunded.set(r.sale_id, (refunded.get(r.sale_id) ?? 0) + r.amount_cents);
  }
  const open = live(rows.sales).filter(
    (s) =>
      (s.kind === "credit" || s.kind === "layby") && !["voided", "cancelled"].includes(s.status),
  );
  const openIds = new Set(open.map((s) => s.id));
  return outstandingBalances(
    open.map((s) => ({
      id: s.id,
      kind: s.kind,
      status: s.status,
      totalCents: s.total_cents,
      refundedCents: refunded.get(s.id) ?? 0,
    })),
    live(rows.payments)
      .filter((p) => openIds.has(p.sale_id))
      .map((p) => ({ saleId: p.sale_id, amountCents: p.amount_cents })),
  );
}

export interface SaleMoney {
  /** Everything taken on the sale, net of void reversals (balance = total − refunds − this). */
  readonly paidCents: number;
  readonly refundedCents: number;
  /** What the customer still owes; never below 0. */
  readonly balanceCents: number;
  /** Money in by method, in method order, without reversals: "how was it paid". */
  readonly methods: readonly { readonly method: PaymentMethod; readonly amountCents: number }[];
}

/** Paid, refunded and owed per sale, as the sale screens and the sales export show them. */
export function saleMoneyFromRows(
  rows: Pick<BusinessRows, "sales" | "payments" | "refunds">,
): Map<string, SaleMoney> {
  const paid = new Map<string, number>();
  const methods = new Map<string, Map<PaymentMethod, number>>();
  for (const p of live(rows.payments)) {
    paid.set(p.sale_id, (paid.get(p.sale_id) ?? 0) + p.amount_cents);
    if (p.kind === "refund") continue;
    const byMethod = methods.get(p.sale_id) ?? new Map<PaymentMethod, number>();
    byMethod.set(p.method, (byMethod.get(p.method) ?? 0) + p.amount_cents);
    methods.set(p.sale_id, byMethod);
  }
  const refunded = new Map<string, number>();
  for (const r of live(rows.refunds)) {
    refunded.set(r.sale_id, (refunded.get(r.sale_id) ?? 0) + r.amount_cents);
  }
  const out = new Map<string, SaleMoney>();
  for (const s of live(rows.sales)) {
    const paidCents = paid.get(s.id) ?? 0;
    const refundedCents = refunded.get(s.id) ?? 0;
    const settled = s.status === "voided" || s.status === "cancelled";
    out.set(s.id, {
      paidCents,
      refundedCents,
      balanceCents: settled
        ? 0
        : Math.max(0, accountBalance({ totalCents: s.total_cents, refundedCents, paidCents })),
      methods: PAYMENT_METHODS.flatMap((method) => {
        const amountCents = methods.get(s.id)?.get(method);
        return amountCents ? [{ method, amountCents }] : [];
      }),
    });
  }
  return out;
}
