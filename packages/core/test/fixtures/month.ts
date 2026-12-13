/**
 * A hand-checked month (December 2026) for the dashboard tests. Every expected
 * number in reports.test.ts is worked out by hand from these rows.
 *
 * Harare is UTC+2, so the timestamps below are Harare time minus two hours.
 *
 * Products: P1 Gel Polish (Gels), P2 Nail File (Tools), P3 Acetone (Liquids).
 *
 *   S5  30 Nov 22:30Z = 1 Dec 00:30 Harare  → December   P2 ×2  $4.00  cash
 *   S1   1 Dec                              completed    P1 ×2 $10.00, P2 ×1 $2.00  cash $12.00
 *   S2   2 Dec  customer Rudo               completed    P1 ×1 $5.00, P3 ×2 $6.00 (estimated cost)
 *                                                       cash $6.00 + EcoCash $5.00
 *   S3   2 Dec                              VOIDED       P2 ×3 $6.00  card +$6.00 / −$6.00
 *   S4   5 Dec 21:30Z = 23:30 Harare, Rudo  part-refunded P1 ×2 $9.00 EcoCash
 *        R1 6 Dec: 1 × P1 back into stock, $4.50 EcoCash
 *   S6  31 Dec 22:30Z = 1 Jan 00:30 Harare → January    P1 ×1 $5.00 cash
 *   S7  20 Nov                              November     P3 ×1 $3.00 cash
 *        R2 10 Dec: 1 × P3, damaged (not restocked), $3.00 cash
 */

import type {
  ReportExpense,
  ReportInput,
  ReportLine,
  ReportMovement,
  ReportPayment,
  ReportRefund,
  ReportRefundLine,
  ReportSale,
} from "../../src/reports";

export const DECEMBER = { from: "2026-12-01", to: "2026-12-31" } as const;

const sale = (
  id: string,
  soldAt: string,
  totalCents: number,
  status: ReportSale["status"] = "completed",
  customer: { id: string; name: string } | null = null,
): ReportSale => ({
  id,
  soldAt,
  kind: "sale",
  status,
  totalCents,
  customerId: customer?.id ?? null,
  customerName: customer?.name ?? null,
});

const RUDO = { id: "C1", name: "Rudo" };

export const sales: ReportSale[] = [
  sale("S1", "2026-12-01T08:00:00.000Z", 1200),
  sale("S2", "2026-12-02T09:00:00.000Z", 1100, "completed", RUDO),
  sale("S3", "2026-12-02T12:00:00.000Z", 600, "voided"),
  sale("S4", "2026-12-05T21:30:00.000Z", 900, "partially_refunded", RUDO),
  sale("S5", "2026-11-30T22:30:00.000Z", 400),
  sale("S6", "2026-12-31T22:30:00.000Z", 500),
  sale("S7", "2026-11-20T10:00:00.000Z", 300, "refunded"),
];

const GEL = { productId: "P1", productName: "Gel Polish", categoryName: "Gels" };
const FILE = { productId: "P2", productName: "Nail File", categoryName: "Tools" };
const ACETONE = { productId: "P3", productName: "Acetone", categoryName: "Liquids" };

const line = (
  id: string,
  saleId: string,
  product: typeof GEL,
  qty: number,
  unitCostCents: number,
  lineTotalCents: number,
  costSource: ReportLine["costSource"] = "average",
): ReportLine => ({ id, saleId, ...product, qty, unitCostCents, lineTotalCents, costSource });

export const lines: ReportLine[] = [
  line("L1", "S1", GEL, 2, 300, 1000),
  line("L2", "S1", FILE, 1, 50, 200),
  line("L3", "S2", GEL, 1, 300, 500),
  line("L4", "S2", ACETONE, 2, 150, 600, "list_estimate"),
  line("L5", "S3", FILE, 3, 50, 600),
  line("L6", "S4", GEL, 2, 300, 900),
  line("L7", "S5", FILE, 2, 50, 400),
  line("L8", "S6", GEL, 1, 300, 500),
  line("L9", "S7", ACETONE, 1, 150, 300, "list_estimate"),
];

const pay = (
  saleId: string,
  paidAt: string,
  method: ReportPayment["method"],
  amountCents: number,
  kind: ReportPayment["kind"] = "payment",
): ReportPayment => ({ saleId, paidAt, method, amountCents, kind });

export const payments: ReportPayment[] = [
  pay("S1", "2026-12-01T08:00:00.000Z", "cash", 1200),
  pay("S2", "2026-12-02T09:00:00.000Z", "cash", 600),
  pay("S2", "2026-12-02T09:00:00.000Z", "ecocash", 500),
  pay("S3", "2026-12-02T12:00:00.000Z", "card", 600),
  pay("S3", "2026-12-02T12:30:00.000Z", "card", -600, "refund"),
  pay("S4", "2026-12-05T21:30:00.000Z", "ecocash", 900),
  pay("S4", "2026-12-06T08:00:00.000Z", "ecocash", -450, "refund"),
  pay("S5", "2026-11-30T22:30:00.000Z", "cash", 400),
  pay("S6", "2026-12-31T22:30:00.000Z", "cash", 500),
  pay("S7", "2026-11-20T10:00:00.000Z", "cash", 300),
  pay("S7", "2026-12-10T10:00:00.000Z", "cash", -300, "refund"),
];

export const refunds: ReportRefund[] = [
  {
    id: "R1",
    saleId: "S4",
    refundedAt: "2026-12-06T08:00:00.000Z",
    amountCents: 450,
    restock: true,
  },
  {
    id: "R2",
    saleId: "S7",
    refundedAt: "2026-12-10T10:00:00.000Z",
    amountCents: 300,
    restock: false,
  },
];

export const refundLines: ReportRefundLine[] = [
  { refundId: "R1", saleLineId: "L6", qty: 1, amountCents: 450 },
  { refundId: "R2", saleLineId: "L9", qty: 1, amountCents: 300 },
];

export const expenses: ReportExpense[] = [
  { spentOn: "2026-12-03", amountUsdCents: 250 },
  { spentOn: "2026-12-15", amountUsdCents: 100 },
  { spentOn: "2026-11-30", amountUsdCents: 999 },
];

export const movements: ReportMovement[] = [
  // 1 gel damaged at $3.00: −$3.00
  { occurredAt: "2026-12-08T10:00:00.000Z", type: "damaged", qty: -1, unitCostCents: 300 },
  // recount found 2 more files at $0.50: +$1.00
  { occurredAt: "2026-12-09T10:00:00.000Z", type: "adjust_count", qty: 2, unitCostCents: 50 },
  // used one with no known cost: $0
  { occurredAt: "2026-12-20T10:00:00.000Z", type: "personal_use", qty: -1, unitCostCents: null },
  // November: outside the period
  { occurredAt: "2026-11-15T10:00:00.000Z", type: "expired", qty: -5, unitCostCents: 300 },
  // Sales and purchases are not losses
  { occurredAt: "2026-12-01T08:00:00.000Z", type: "sale", qty: -2, unitCostCents: 300 },
  { occurredAt: "2026-12-04T08:00:00.000Z", type: "purchase", qty: 24, unitCostCents: 97 },
];

export const month: ReportInput = {
  sales,
  lines,
  payments,
  refunds,
  refundLines,
  expenses,
  movements,
};
