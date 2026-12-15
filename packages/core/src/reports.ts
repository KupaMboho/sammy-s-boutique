/**
 * Dashboard numbers (ADR-015). Pure functions over rows the app has already
 * loaded; every figure is integer cents or units.
 *
 * - A sale counts in the period of its Harare sale date unless it is voided,
 *   cancelled or an open lay-by.
 * - A refund counts in the period it was given, even when the sale was earlier.
 *   It reduces revenue by what was paid back, and reduces cost of goods only when
 *   the goods went back into stock; unsaleable returns stay a cost.
 * - Gross profit = revenue − cost of goods (the cost snapshot on each sale line).
 * - Net profit = gross profit − expenses − stock written off (damaged, expired,
 *   used, recount differences, at the cost recorded on the movement).
 */

import { accountBalance } from "./accounts";
import { type Cents, divideRounded } from "./money";
import { type PaymentMethod } from "./payments";
import { type Period, datesInPeriod, daysBetween, harareDate, inPeriod } from "./period";
import { type SaleStatus } from "./sales";

export type CostSource = "average" | "list_estimate" | "unknown";
export type SaleKind = "sale" | "layby" | "credit";

export interface ReportSale {
  readonly id: string;
  /**
   * When the sale counts. A lay-by counts when it is handed over or cancelled
   * (`closed_at`), not when it was opened (ADR-016); everything else when sold.
   */
  readonly soldAt: string;
  readonly kind: SaleKind;
  readonly status: SaleStatus;
  readonly totalCents: Cents;
  readonly customerId: string | null;
  readonly customerName: string | null;
  /** Cancelled lay-by: what Sammy kept of the deposit. Counts as income on `soldAt`. */
  readonly keptCents?: Cents;
}

export interface ReportLine {
  readonly id: string;
  readonly saleId: string;
  readonly productId: string;
  readonly productName: string;
  readonly categoryName: string | null;
  readonly qty: number;
  readonly unitCostCents: Cents;
  readonly lineTotalCents: Cents;
  readonly costSource: CostSource;
}

export interface ReportPayment {
  readonly saleId: string;
  readonly paidAt: string;
  readonly method: PaymentMethod;
  /** Negative for refunds and void reversals. */
  readonly amountCents: Cents;
  readonly kind: "payment" | "deposit" | "refund";
}

export interface ReportRefund {
  readonly id: string;
  readonly saleId: string;
  readonly refundedAt: string;
  readonly amountCents: Cents;
  readonly restock: boolean;
}

export interface ReportRefundLine {
  readonly refundId: string;
  readonly saleLineId: string;
  readonly qty: number;
  readonly amountCents: Cents;
}

export interface ReportExpense {
  readonly spentOn: string;
  readonly amountUsdCents: Cents;
}

export const LOSS_MOVEMENT_TYPES = ["adjust_count", "damaged", "expired", "personal_use"] as const;

export interface ReportMovement {
  readonly occurredAt: string;
  readonly type: string;
  readonly qty: number;
  readonly unitCostCents: Cents | null;
}

export interface ReportInput {
  readonly sales: readonly ReportSale[];
  /** Lines of the period's sales and of any sale refunded in the period. */
  readonly lines: readonly ReportLine[];
  readonly payments: readonly ReportPayment[];
  readonly refunds: readonly ReportRefund[];
  readonly refundLines: readonly ReportRefundLine[];
  readonly expenses: readonly ReportExpense[];
  readonly movements: readonly ReportMovement[];
}

export interface ProductPerformance {
  readonly productId: string;
  readonly name: string;
  readonly categoryName: string;
  /** Sold minus returned. */
  readonly units: number;
  readonly revenueCents: Cents;
  readonly cogsCents: Cents;
  readonly profitCents: Cents;
}

export interface CategoryPerformance {
  readonly categoryName: string;
  readonly units: number;
  readonly revenueCents: Cents;
  readonly profitCents: Cents;
}

export interface DayPoint {
  readonly date: string;
  readonly revenueCents: Cents;
  readonly profitCents: Cents;
}

export interface PaymentMix {
  readonly method: PaymentMethod;
  readonly amountCents: Cents;
}

export interface CustomerTotal {
  readonly customerId: string;
  readonly name: string;
  readonly salesCount: number;
  readonly revenueCents: Cents;
}

export interface Report {
  readonly period: Period;
  readonly salesCount: number;
  /** Total of the period's sales, before refunds. */
  readonly salesTotalCents: Cents;
  readonly refundsCents: Cents;
  /** Deposits kept from cancelled lay-bys: income with no goods sold. */
  readonly keptDepositsCents: Cents;
  /** Sales total − refunds + kept deposits. */
  readonly revenueCents: Cents;
  /** Sales total ÷ number of sales; 0 with no sales. */
  readonly averageSaleCents: Cents;
  readonly cogsCents: Cents;
  readonly grossProfitCents: Cents;
  /** Gross profit ÷ revenue in basis points (4211 = 42.11%); null with no revenue. */
  readonly marginBp: number | null;
  readonly expensesCents: Cents;
  readonly stockLossCents: Cents;
  readonly netProfitCents: Cents;
  /** Units sold whose cost is the supplier-list estimate or unknown (ADR-012). */
  readonly estimatedCostUnits: number;
  readonly estimatedCogsCents: Cents;
  readonly unknownCostUnits: number;
  readonly products: readonly ProductPerformance[];
  readonly categories: readonly CategoryPerformance[];
  readonly bestByUnits: readonly ProductPerformance[];
  readonly bestByProfit: readonly ProductPerformance[];
  readonly paymentMix: readonly PaymentMix[];
  readonly daily: readonly DayPoint[];
  readonly topCustomers: readonly CustomerTotal[];
}

const TOP_N = 5;
const UNCATEGORISED = "Other";

/** Whether a sale is real revenue: not voided, cancelled or still an open lay-by. */
export function countsAsSale(sale: Pick<ReportSale, "status">): boolean {
  return sale.status !== "voided" && sale.status !== "cancelled" && sale.status !== "open";
}

interface ProductAcc {
  productId: string;
  name: string;
  categoryName: string;
  units: number;
  revenueCents: number;
  cogsCents: number;
}

export function buildReport(input: ReportInput, period: Period): Report {
  const saleById = new Map(input.sales.map((s) => [s.id, s]));
  const lineById = new Map(input.lines.map((l) => [l.id, l]));
  const linesBySale = new Map<string, ReportLine[]>();
  for (const line of input.lines) {
    const list = linesBySale.get(line.saleId) ?? [];
    list.push(line);
    linesBySale.set(line.saleId, list);
  }

  const days = new Map<string, { revenue: number; cogs: number }>(
    datesInPeriod(period).map((d) => [d, { revenue: 0, cogs: 0 }]),
  );
  const products = new Map<string, ProductAcc>();
  const productAcc = (line: ReportLine): ProductAcc => {
    let acc = products.get(line.productId);
    if (!acc) {
      acc = {
        productId: line.productId,
        name: line.productName,
        categoryName: line.categoryName ?? UNCATEGORISED,
        units: 0,
        revenueCents: 0,
        cogsCents: 0,
      };
      products.set(line.productId, acc);
    }
    return acc;
  };
  const customers = new Map<string, { name: string; count: number; revenue: number }>();
  const customerAcc = (sale: ReportSale) => {
    if (!sale.customerId) return null;
    let acc = customers.get(sale.customerId);
    if (!acc) {
      acc = { name: sale.customerName ?? "Customer", count: 0, revenue: 0 };
      customers.set(sale.customerId, acc);
    }
    return acc;
  };

  let salesCount = 0;
  let salesTotal = 0;
  let cogs = 0;
  let estimatedUnits = 0;
  let estimatedCogs = 0;
  let unknownUnits = 0;

  for (const sale of input.sales) {
    if (!countsAsSale(sale) || !inPeriod(sale.soldAt, period)) continue;
    salesCount += 1;
    salesTotal += sale.totalCents;
    const day = days.get(harareDate(sale.soldAt));
    if (day) day.revenue += sale.totalCents;
    const customer = customerAcc(sale);
    if (customer) {
      customer.count += 1;
      customer.revenue += sale.totalCents;
    }
    for (const line of linesBySale.get(sale.id) ?? []) {
      const lineCost = line.qty * line.unitCostCents;
      cogs += lineCost;
      if (day) day.cogs += lineCost;
      if (line.costSource === "list_estimate") {
        estimatedUnits += line.qty;
        estimatedCogs += lineCost;
      } else if (line.costSource === "unknown") {
        unknownUnits += line.qty;
      }
      const acc = productAcc(line);
      acc.units += line.qty;
      acc.revenueCents += line.lineTotalCents;
      acc.cogsCents += lineCost;
    }
  }

  let refunds = 0;
  const refundLinesByRefund = new Map<string, ReportRefundLine[]>();
  for (const rl of input.refundLines) {
    const list = refundLinesByRefund.get(rl.refundId) ?? [];
    list.push(rl);
    refundLinesByRefund.set(rl.refundId, list);
  }
  for (const refund of input.refunds) {
    if (!inPeriod(refund.refundedAt, period)) continue;
    const sale = saleById.get(refund.saleId);
    if (sale && !countsAsSale(sale)) continue;
    refunds += refund.amountCents;
    const day = days.get(harareDate(refund.refundedAt));
    if (day) day.revenue -= refund.amountCents;
    if (sale) {
      const customer = customerAcc(sale);
      if (customer) customer.revenue -= refund.amountCents;
    }
    for (const rl of refundLinesByRefund.get(refund.id) ?? []) {
      const line = lineById.get(rl.saleLineId);
      if (!line) continue;
      const acc = productAcc(line);
      acc.units -= rl.qty;
      acc.revenueCents -= rl.amountCents;
      if (refund.restock) {
        const returnedCost = rl.qty * line.unitCostCents;
        cogs -= returnedCost;
        acc.cogsCents -= returnedCost;
        if (day) day.cogs -= returnedCost;
      }
    }
  }

  let kept = 0;
  for (const sale of input.sales) {
    if (sale.status !== "cancelled" || !sale.keptCents || !inPeriod(sale.soldAt, period)) continue;
    kept += sale.keptCents;
    const day = days.get(harareDate(sale.soldAt));
    if (day) day.revenue += sale.keptCents;
    const customer = customerAcc(sale);
    if (customer) customer.revenue += sale.keptCents;
  }

  const revenue = salesTotal - refunds + kept;
  const grossProfit = revenue - cogs;

  let expenses = 0;
  for (const e of input.expenses) {
    if (e.spentOn >= period.from && e.spentOn <= period.to) expenses += e.amountUsdCents;
  }

  let stockLoss = 0;
  const lossTypes: readonly string[] = LOSS_MOVEMENT_TYPES;
  for (const m of input.movements) {
    if (!lossTypes.includes(m.type) || !inPeriod(m.occurredAt, period)) continue;
    stockLoss -= m.qty * (m.unitCostCents ?? 0);
  }

  const productList: ProductPerformance[] = [...products.values()]
    .map((p) => ({ ...p, profitCents: p.revenueCents - p.cogsCents }))
    .sort((a, b) => b.revenueCents - a.revenueCents || a.name.localeCompare(b.name));

  const categoryMap = new Map<string, { units: number; revenue: number; profit: number }>();
  for (const p of productList) {
    const c = categoryMap.get(p.categoryName) ?? { units: 0, revenue: 0, profit: 0 };
    c.units += p.units;
    c.revenue += p.revenueCents;
    c.profit += p.profitCents;
    categoryMap.set(p.categoryName, c);
  }
  const categories = [...categoryMap.entries()]
    .map(([categoryName, c]) => ({
      categoryName,
      units: c.units,
      revenueCents: c.revenue,
      profitCents: c.profit,
    }))
    .sort((a, b) => b.profitCents - a.profitCents || a.categoryName.localeCompare(b.categoryName));

  const sold = productList.filter((p) => p.units > 0);
  const bestByUnits = [...sold]
    .sort((a, b) => b.units - a.units || a.name.localeCompare(b.name))
    .slice(0, TOP_N);
  const bestByProfit = [...sold]
    .sort((a, b) => b.profitCents - a.profitCents || a.name.localeCompare(b.name))
    .slice(0, TOP_N);

  const mix = new Map<PaymentMethod, number>();
  for (const p of input.payments) {
    if (!inPeriod(p.paidAt, period)) continue;
    mix.set(p.method, (mix.get(p.method) ?? 0) + p.amountCents);
  }
  const paymentMix = [...mix.entries()]
    .filter(([, amount]) => amount !== 0)
    .map(([method, amountCents]) => ({ method, amountCents }))
    .sort((a, b) => b.amountCents - a.amountCents);

  const topCustomers = [...customers.entries()]
    .map(([customerId, c]) => ({
      customerId,
      name: c.name,
      salesCount: c.count,
      revenueCents: c.revenue,
    }))
    .sort((a, b) => b.revenueCents - a.revenueCents || a.name.localeCompare(b.name))
    .slice(0, TOP_N);

  return {
    period,
    salesCount,
    salesTotalCents: salesTotal,
    refundsCents: refunds,
    keptDepositsCents: kept,
    revenueCents: revenue,
    averageSaleCents: salesCount === 0 ? 0 : divideRounded(salesTotal, salesCount),
    cogsCents: cogs,
    grossProfitCents: grossProfit,
    marginBp: revenue === 0 ? null : divideRounded(grossProfit * 10_000, revenue),
    expensesCents: expenses,
    stockLossCents: stockLoss,
    netProfitCents: grossProfit - expenses - stockLoss,
    estimatedCostUnits: estimatedUnits,
    estimatedCogsCents: estimatedCogs,
    unknownCostUnits: unknownUnits,
    products: productList,
    categories,
    bestByUnits,
    bestByProfit,
    paymentMix,
    daily: [...days.entries()].map(([date, d]) => ({
      date,
      revenueCents: d.revenue,
      profitCents: d.revenue - d.cogs,
    })),
    topCustomers,
  };
}

/** "42.11%" from basis points. */
/**
 * Change from `previous` to `current` in basis points (2460 = up 24.60%), rounded
 * half away from zero. Null when there is nothing to compare with (previous is 0).
 * A loss that shrinks is an improvement: the change is measured against the size
 * of the previous figure.
 */
export function changeBp(current: number, previous: number): number | null {
  if (previous === 0) return null;
  return divideRounded((current - previous) * 10_000, Math.abs(previous));
}

/** Revenue so far on each day of the period (the growth line). */
export function runningRevenue(
  daily: readonly DayPoint[],
): { readonly date: string; readonly totalCents: Cents }[] {
  let total = 0;
  return daily.map((d) => {
    total += d.revenueCents;
    return { date: d.date, totalCents: total };
  });
}

export function formatPercentBp(bp: number): string {
  const sign = bp < 0 ? "-" : "";
  const abs = Math.abs(bp);
  return `${sign}${Math.floor(abs / 100)}.${String(abs % 100).padStart(2, "0")}%`;
}

// ---------------------------------------------------------------------------
// Slow movers
// ---------------------------------------------------------------------------

export interface StockProduct {
  readonly productId: string;
  readonly name: string;
  readonly onHand: number;
  readonly avgCostCents: Cents | null;
  /** Last sale that still counts (not voided), or null if never sold. */
  readonly lastSoldAt: string | null;
}

/** Slow movers in the monthly report (phone and website): not sold in this many days. */
export const REPORT_SLOW_DAYS = 30;

export interface SlowMover {
  readonly productId: string;
  readonly name: string;
  readonly onHand: number;
  /** On hand × average cost; 0 when the cost is not known yet. */
  readonly valueCents: Cents;
  readonly costKnown: boolean;
  /** Days since the last sale, or null if never sold. */
  readonly daysSinceSold: number | null;
}

/**
 * Products with stock that have not sold in the last `days` days: never sold, or
 * last sold `days` or more days before `today` (Harare dates). Most money tied up first.
 */
export function slowMovers(
  products: readonly StockProduct[],
  today: string,
  days: number,
): SlowMover[] {
  return products
    .filter((p) => p.onHand > 0)
    .map((p) => ({
      productId: p.productId,
      name: p.name,
      onHand: p.onHand,
      valueCents: p.onHand * (p.avgCostCents ?? 0),
      costKnown: p.avgCostCents !== null,
      daysSinceSold: p.lastSoldAt === null ? null : daysBetween(harareDate(p.lastSoldAt), today),
    }))
    .filter((p) => p.daysSinceSold === null || p.daysSinceSold >= days)
    .sort((a, b) => b.valueCents - a.valueCents || a.name.localeCompare(b.name));
}

// ---------------------------------------------------------------------------
// Credit and lay-by balances, cash-up
// ---------------------------------------------------------------------------

export interface OutstandingTotals {
  readonly creditCents: Cents;
  readonly laybyCents: Cents;
}

/**
 * What customers still owe on credit sales and open lay-bys, as of now. Balance
 * = total − refunds − payments (accounts.ts); an overpaid account counts as 0.
 */
export function outstandingBalances(
  sales: readonly (Pick<ReportSale, "id" | "kind" | "status" | "totalCents"> & {
    readonly refundedCents?: Cents;
  })[],
  payments: readonly Pick<ReportPayment, "saleId" | "amountCents">[],
): OutstandingTotals {
  const paid = new Map<string, number>();
  for (const p of payments) paid.set(p.saleId, (paid.get(p.saleId) ?? 0) + p.amountCents);
  let credit = 0;
  let layby = 0;
  for (const s of sales) {
    if (s.kind === "sale" || s.status === "voided" || s.status === "cancelled") continue;
    const owed = Math.max(
      0,
      accountBalance({
        totalCents: s.totalCents,
        refundedCents: s.refundedCents ?? 0,
        paidCents: paid.get(s.id) ?? 0,
      }),
    );
    if (s.kind === "credit") credit += owed;
    else layby += owed;
  }
  return { creditCents: credit, laybyCents: layby };
}

/**
 * Cash that should be in hand from one Harare day's trading: cash payments (already
 * net of change) minus cash refunds and void reversals. Excludes any float.
 */
export function expectedCash(
  payments: readonly Pick<ReportPayment, "paidAt" | "method" | "amountCents">[],
  date: string,
): Cents {
  let total = 0;
  for (const p of payments) {
    if (p.method === "cash" && harareDate(p.paidAt) === date) total += p.amountCents;
  }
  return total;
}
