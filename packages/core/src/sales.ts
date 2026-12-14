/**
 * Sale lifecycle rules: receipt numbers, void and refund (rule 7: nothing
 * financial is deleted; a mistake is voided, a return is refunded, both with a
 * reason, and both write new rows rather than editing old ones).
 *
 * Void   = the sale should never have happened (rung up wrong). Every unit goes
 *          back to stock and every payment is reversed with a negative payment.
 *          Only a sale with no refunds can be voided.
 * Refund = goods came back. Any number of units from any lines, over one or more
 *          visits; stock returns when Sammy says it is resaleable; the money goes
 *          back as one negative payment.
 */

import { type Cents, divideRounded } from "./money";
import type { PaymentMethod } from "./payments";

export const SALE_STATUSES = [
  "completed",
  "open",
  "voided",
  "refunded",
  "partially_refunded",
  "cancelled",
] as const;
export type SaleStatus = (typeof SALE_STATUSES)[number];

export const SALE_STATUS_LABELS: Record<SaleStatus, string> = {
  completed: "Completed",
  open: "Open",
  voided: "Voided",
  refunded: "Refunded",
  partially_refunded: "Part refunded",
  cancelled: "Cancelled",
};

/** "P-0042": device prefix (P phone, T tablet) + per-device sequence (ADR-004). */
export function formatReceiptNo(prefix: string, seq: number): string {
  if (!Number.isInteger(seq) || seq <= 0) throw new RangeError(`bad receipt sequence ${seq}`);
  return `${prefix}-${String(seq).padStart(4, "0")}`;
}

/**
 * The next free receipt sequence for this device, given every receipt number it
 * knows (its own and those pulled from the other device). A reinstalled phone
 * starts again at P-0001; once its old sales come back from the backup, this moves
 * it past them, so new receipts do not repeat old numbers (ADR-017).
 */
export function nextReceiptSeq(
  prefix: string,
  receiptNos: readonly string[],
  current: number,
): number {
  let next = current;
  for (const receiptNo of receiptNos) {
    if (!receiptNo.startsWith(`${prefix}-`)) continue;
    const digits = receiptNo.slice(prefix.length + 1);
    if (!/^\d+$/.test(digits)) continue;
    const seq = Number(digits);
    if (Number.isSafeInteger(seq) && seq >= next) next = seq + 1;
  }
  return next;
}

export function canVoid(status: SaleStatus): boolean {
  return status === "completed";
}

export function canRefund(status: SaleStatus): boolean {
  return status === "completed" || status === "partially_refunded";
}

/** A reason Sammy will still understand in a month. */
export function cleanReason(raw: string): string | null {
  const reason = raw.trim().replace(/\s+/g, " ");
  return reason.length >= 3 ? reason : null;
}

export interface PaymentReversal {
  readonly method: PaymentMethod;
  /** Negative. */
  readonly amountCents: Cents;
}

/** One negative payment per method the sale was paid with. */
export function voidReversals(
  payments: readonly { readonly method: PaymentMethod; readonly amountCents: Cents }[],
): readonly PaymentReversal[] {
  const totals = new Map<PaymentMethod, Cents>();
  for (const p of payments) totals.set(p.method, (totals.get(p.method) ?? 0) + p.amountCents);
  return [...totals]
    .filter(([, amount]) => amount !== 0)
    .map(([method, amount]) => ({ method, amountCents: -amount }));
}

export interface RefundableLine {
  readonly saleLineId: string;
  readonly soldQty: number;
  readonly refundedQty: number;
  /** What the customer paid for the whole line (cart discount share included). */
  readonly lineTotalCents: Cents;
}

/**
 * Money back for `qty` more units of a line. Apportioned so that refunding a
 * line in pieces always adds up to exactly its line total, whatever the
 * rounding: 3 units for $5.00 refund as $1.67 + $1.66 + $1.67.
 */
export function refundAmountCents(line: RefundableLine, qty: number): Cents {
  if (!Number.isInteger(qty) || qty <= 0) throw new RangeError("Refund quantity must be positive");
  const remaining = line.soldQty - line.refundedQty;
  if (qty > remaining) {
    throw new RangeError(`Only ${remaining} of ${line.soldQty} can still be refunded`);
  }
  const upTo = (units: number): Cents =>
    units === line.soldQty
      ? line.lineTotalCents
      : divideRounded(line.lineTotalCents * units, line.soldQty);
  return upTo(line.refundedQty + qty) - upTo(line.refundedQty);
}

export interface RefundRequest {
  readonly saleLineId: string;
  readonly qty: number;
}

export interface RefundPlanLine {
  readonly saleLineId: string;
  readonly qty: number;
  readonly amountCents: Cents;
}

export interface RefundPlan {
  readonly lines: readonly RefundPlanLine[];
  readonly amountCents: Cents;
  readonly statusAfter: Extract<SaleStatus, "refunded" | "partially_refunded">;
}

export function planRefund(
  saleLines: readonly RefundableLine[],
  requests: readonly RefundRequest[],
): RefundPlan {
  const byId = new Map(saleLines.map((l) => [l.saleLineId, l]));
  const wanted = new Map<string, number>();
  for (const r of requests) {
    if (r.qty === 0) continue;
    if (!byId.has(r.saleLineId)) throw new RangeError(`Line ${r.saleLineId} is not on this sale`);
    wanted.set(r.saleLineId, (wanted.get(r.saleLineId) ?? 0) + r.qty);
  }
  if (wanted.size === 0) throw new RangeError("Choose at least one item to refund");

  const lines: RefundPlanLine[] = [];
  for (const line of saleLines) {
    const qty = wanted.get(line.saleLineId);
    if (qty === undefined) continue;
    lines.push({ saleLineId: line.saleLineId, qty, amountCents: refundAmountCents(line, qty) });
  }

  const everything = saleLines.every(
    (l) => l.soldQty - l.refundedQty === (wanted.get(l.saleLineId) ?? 0),
  );
  return {
    lines,
    amountCents: lines.reduce((sum, l) => sum + l.amountCents, 0),
    statusAfter: everything ? "refunded" : "partially_refunded",
  };
}
