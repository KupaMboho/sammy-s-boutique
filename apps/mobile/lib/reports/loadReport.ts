import {
  LOSS_MOVEMENT_TYPES,
  type OutstandingTotals,
  type PaymentMethod,
  type Period,
  type Report,
  type ReportLine,
  type ReportPayment,
  type SaleKind,
  type SaleStatus,
  type StockProduct,
  buildReport,
  outstandingBalances,
  utcWindow,
} from "@sammys/core";
import type { Db } from "../db/port";

/**
 * Loads the rows a report needs and hands them to `buildReport` in core, which
 * decides every number (ADR-015). The SQL only narrows by a UTC window; core
 * applies the exact Harare dates.
 *
 * Sales refunded in the period are loaded too, even if sold earlier, so their
 * line costs are known.
 */
export async function loadReport(db: Db, period: Period): Promise<Report> {
  const w = utcWindow(period);
  const p = { $from: w.fromIso, $to: w.toIso };
  const refundsInWindow = `select id from refunds where deleted_at is null and refunded_at >= $from and refunded_at < $to`;
  const salesInScope = `select id from sales where deleted_at is null and (
      (sold_at >= $from and sold_at < $to)
      or id in (select sale_id from refunds where deleted_at is null and refunded_at >= $from and refunded_at < $to))`;

  const [sales, lines, payments, refunds, refundLines, expenses, movements] = await Promise.all([
    db.all<{
      id: string;
      sold_at: string;
      kind: SaleKind;
      status: SaleStatus;
      total_cents: number;
      customer_id: string | null;
      customer_name: string | null;
    }>(
      `select s.id, s.sold_at, s.kind, s.status, s.total_cents, s.customer_id, c.name as customer_name
       from sales s left join customers c on c.id = s.customer_id
       where s.id in (${salesInScope})`,
      p,
    ),
    db.all<{
      id: string;
      sale_id: string;
      product_id: string;
      product_name: string;
      category_name: string | null;
      qty: number;
      unit_cost_usd_cents: number;
      line_total_cents: number;
      cost_source: ReportLine["costSource"];
    }>(
      `select l.id, l.sale_id, l.product_id, l.product_name, c.name as category_name, l.qty,
              l.unit_cost_usd_cents, l.line_total_cents, l.cost_source
       from sale_lines l
       left join products pr on pr.id = l.product_id
       left join categories c on c.id = pr.category_id
       where l.deleted_at is null and l.sale_id in (${salesInScope})`,
      p,
    ),
    db.all<{
      sale_id: string;
      paid_at: string;
      method: PaymentMethod;
      amount_cents: number;
      kind: ReportPayment["kind"];
    }>(
      `select sale_id, paid_at, method, amount_cents, kind from payments
       where deleted_at is null and paid_at >= $from and paid_at < $to`,
      p,
    ),
    db.all<{
      id: string;
      sale_id: string;
      refunded_at: string;
      amount_cents: number;
      restock: number;
    }>(
      `select id, sale_id, refunded_at, amount_cents, restock from refunds
       where id in (${refundsInWindow})`,
      p,
    ),
    db.all<{ refund_id: string; sale_line_id: string; qty: number; amount_cents: number }>(
      `select refund_id, sale_line_id, qty, amount_cents from refund_lines
       where deleted_at is null and refund_id in (${refundsInWindow})`,
      p,
    ),
    db.all<{ spent_on: string; amount_usd_cents: number }>(
      `select spent_on, amount_usd_cents from expenses
       where deleted_at is null and spent_on >= $fromDate and spent_on <= $toDate`,
      { $fromDate: period.from, $toDate: period.to },
    ),
    db.all<{ occurred_at: string; type: string; qty: number; unit_cost_usd_cents: number | null }>(
      `select occurred_at, type, qty, unit_cost_usd_cents from stock_movements
       where deleted_at is null and occurred_at >= $from and occurred_at < $to
         and type in (${LOSS_MOVEMENT_TYPES.map((t) => `'${t}'`).join(",")})`,
      p,
    ),
  ]);

  return buildReport(
    {
      sales: sales.map((s) => ({
        id: s.id,
        soldAt: s.sold_at,
        kind: s.kind,
        status: s.status,
        totalCents: s.total_cents,
        customerId: s.customer_id,
        customerName: s.customer_name,
      })),
      lines: lines.map((l) => ({
        id: l.id,
        saleId: l.sale_id,
        productId: l.product_id,
        productName: l.product_name,
        categoryName: l.category_name,
        qty: l.qty,
        unitCostCents: l.unit_cost_usd_cents,
        lineTotalCents: l.line_total_cents,
        costSource: l.cost_source,
      })),
      payments: payments.map((x) => ({
        saleId: x.sale_id,
        paidAt: x.paid_at,
        method: x.method,
        amountCents: x.amount_cents,
        kind: x.kind,
      })),
      refunds: refunds.map((r) => ({
        id: r.id,
        saleId: r.sale_id,
        refundedAt: r.refunded_at,
        amountCents: r.amount_cents,
        restock: r.restock === 1,
      })),
      refundLines: refundLines.map((r) => ({
        refundId: r.refund_id,
        saleLineId: r.sale_line_id,
        qty: r.qty,
        amountCents: r.amount_cents,
      })),
      expenses: expenses.map((e) => ({ spentOn: e.spent_on, amountUsdCents: e.amount_usd_cents })),
      movements: movements.map((m) => ({
        occurredAt: m.occurred_at,
        type: m.type,
        qty: m.qty,
        unitCostCents: m.unit_cost_usd_cents,
      })),
    },
    period,
  );
}

/**
 * Every product with stock on hand, cached average cost and its last counted sale
 * (voided, cancelled and open lay-by sales don't count), for slow movers.
 */
export async function loadStockProducts(db: Db): Promise<StockProduct[]> {
  const rows = await db.all<{
    id: string;
    name: string;
    variant: string | null;
    on_hand: number;
    avg: number | null;
    last_sold_at: string | null;
  }>(
    `select p.id, p.name, p.variant, p.avg_cost_usd_cents as avg,
            coalesce((select sum(m.qty) from stock_movements m
                      where m.product_id = p.id and m.deleted_at is null), 0) as on_hand,
            (select max(s.sold_at) from sale_lines l join sales s on s.id = l.sale_id
              where l.product_id = p.id and l.deleted_at is null and s.deleted_at is null
                and s.status not in ('voided','cancelled','open')) as last_sold_at
     from products p where p.deleted_at is null`,
  );
  return rows.map((r) => ({
    productId: r.id,
    name: r.variant ? `${r.name} (${r.variant})` : r.name,
    onHand: r.on_hand,
    avgCostCents: r.avg,
    lastSoldAt: r.last_sold_at,
  }));
}

/** What customers still owe on credit sales and lay-bys (Phase 4 creates them). */
export async function loadOutstanding(db: Db): Promise<OutstandingTotals> {
  const sales = await db.all<{
    id: string;
    kind: SaleKind;
    status: SaleStatus;
    total_cents: number;
  }>(
    `select id, kind, status, total_cents from sales
     where deleted_at is null and kind in ('credit','layby') and status not in ('voided','cancelled')`,
  );
  if (sales.length === 0) return { creditCents: 0, laybyCents: 0 };
  const payments = await db.all<{ sale_id: string; amount_cents: number }>(
    `select p.sale_id, p.amount_cents from payments p join sales s on s.id = p.sale_id
     where p.deleted_at is null and s.deleted_at is null and s.kind in ('credit','layby')`,
  );
  return outstandingBalances(
    sales.map((s) => ({ id: s.id, kind: s.kind, status: s.status, totalCents: s.total_cents })),
    payments.map((x) => ({ saleId: x.sale_id, amountCents: x.amount_cents })),
  );
}
