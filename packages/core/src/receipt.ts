/**
 * Receipts: an HTML page for expo-print to turn into a PDF, and a plain-text
 * version for a WhatsApp message. Pure string work, so both are tested here and
 * both work offline.
 *
 * Colours are copies of @sammys/ui tokens (plum 500, neutral 600/200/900, danger):
 * core does not depend on the UI package, and a PDF needs literal CSS.
 *
 * Every value from the database is escaped before it goes into the HTML: product
 * names, customer names and the footer are all typed by a person.
 */

import { escapeHtml } from "./html";
import { type Cents, formatUsd } from "./money";
import { PAYMENT_METHOD_LABELS, type PaymentMethod } from "./payments";
import { SALE_STATUS_LABELS, type SaleStatus } from "./sales";

export const RECEIPT_TIME_ZONE = "Africa/Harare";

export interface ReceiptLine {
  readonly name: string;
  readonly qty: number;
  readonly unitPriceCents: Cents;
  readonly multibuyDiscountCents: Cents;
  readonly lineDiscountCents: Cents;
  /** Before the cart discount: what the line shows. */
  readonly amountCents: Cents;
}

export interface ReceiptPayment {
  readonly method: PaymentMethod;
  /** Negative for a refund or void reversal. */
  readonly amountCents: Cents;
  readonly tenderedCents: Cents | null;
  readonly changeCents: Cents | null;
}

export interface ReceiptData {
  readonly business: {
    readonly name: string;
    readonly tagline: string | null;
    readonly phone: string | null;
    readonly footer: string | null;
  };
  readonly receiptNo: string;
  readonly soldAt: string;
  readonly status: SaleStatus;
  readonly customerName: string | null;
  readonly lines: readonly ReceiptLine[];
  readonly subtotalCents: Cents;
  readonly multibuyDiscountCents: Cents;
  readonly lineDiscountCents: Cents;
  readonly cartDiscountCents: Cents;
  readonly totalCents: Cents;
  readonly payments: readonly ReceiptPayment[];
  /** Lay-by and credit receipts show what is still to pay (ADR-016). Default "sale". */
  readonly kind?: "sale" | "layby" | "credit";
  readonly balanceCents?: Cents;
  readonly dueDate?: string | null;
}

/** "13 Dec 2026, 14:05" in Harare time. */
export function formatReceiptDate(iso: string): string {
  return new Intl.DateTimeFormat("en-GB", {
    timeZone: RECEIPT_TIME_ZONE,
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).format(new Date(iso));
}

/** "31 Dec 2026" from a stored due date (already a Harare calendar date). */
function formatDueDate(date: string): string {
  return new Intl.DateTimeFormat("en-GB", {
    timeZone: "UTC",
    day: "numeric",
    month: "short",
    year: "numeric",
  }).format(new Date(`${date}T00:00:00Z`));
}

/** "13 Dec 2026" in Harare time. */
export function formatShortDate(iso: string): string {
  return new Intl.DateTimeFormat("en-GB", {
    timeZone: RECEIPT_TIME_ZONE,
    day: "numeric",
    month: "short",
    year: "numeric",
  }).format(new Date(iso));
}

function lineDetail(line: ReceiptLine): string[] {
  const details = [`${line.qty} × ${formatUsd(line.unitPriceCents)}`];
  if (line.multibuyDiscountCents > 0)
    details.push(`multi-buy −${formatUsd(line.multibuyDiscountCents)}`);
  if (line.lineDiscountCents > 0) details.push(`discount −${formatUsd(line.lineDiscountCents)}`);
  return details;
}

interface Summary {
  readonly label: string;
  readonly value: string;
  readonly strong?: boolean;
}

function summaryRows(data: ReceiptData): Summary[] {
  const rows: Summary[] = [];
  const grossCents = data.subtotalCents + data.multibuyDiscountCents;
  const hasDeductions =
    data.multibuyDiscountCents > 0 || data.lineDiscountCents > 0 || data.cartDiscountCents > 0;
  if (hasDeductions) rows.push({ label: "Items", value: formatUsd(grossCents) });
  if (data.multibuyDiscountCents > 0)
    rows.push({ label: "Multi-buy savings", value: `−${formatUsd(data.multibuyDiscountCents)}` });
  if (data.lineDiscountCents > 0)
    rows.push({ label: "Item discounts", value: `−${formatUsd(data.lineDiscountCents)}` });
  if (data.cartDiscountCents > 0)
    rows.push({ label: "Discount", value: `−${formatUsd(data.cartDiscountCents)}` });
  rows.push({ label: "Total", value: formatUsd(data.totalCents), strong: true });

  for (const p of data.payments) {
    const label = PAYMENT_METHOD_LABELS[p.method];
    if (p.amountCents < 0) {
      rows.push({ label: `Refunded (${label})`, value: `−${formatUsd(-p.amountCents)}` });
    } else if (p.method === "cash" && p.tenderedCents !== null) {
      rows.push({ label: "Cash received", value: formatUsd(p.tenderedCents) });
      if (p.changeCents) rows.push({ label: "Change", value: formatUsd(p.changeCents) });
    } else {
      rows.push({ label, value: formatUsd(p.amountCents) });
    }
  }
  if ((data.kind === "layby" || data.kind === "credit") && data.status !== "cancelled") {
    const balance = Math.max(0, data.balanceCents ?? 0);
    rows.push({ label: "Still to pay", value: formatUsd(balance), strong: true });
    if (balance > 0 && data.dueDate)
      rows.push({ label: "Due by", value: formatDueDate(data.dueDate) });
  }
  return rows;
}

function statusNote(data: ReceiptData): string | null {
  if (data.kind === "layby" && data.status === "open") return "LAY-BY: GOODS HELD UNTIL PAID";
  if (data.kind === "layby" && data.status === "completed") return "LAY-BY: PAID AND COLLECTED";
  if (data.kind === "credit" && data.status === "completed") {
    return (data.balanceCents ?? 0) > 0 ? "CREDIT SALE" : "CREDIT SALE: PAID";
  }
  return data.status === "completed" ? null : SALE_STATUS_LABELS[data.status].toUpperCase();
}

export function receiptText(data: ReceiptData): string {
  const out: string[] = [`*${data.business.name}*`];
  if (data.business.tagline) out.push(data.business.tagline);
  out.push(`Receipt ${data.receiptNo} · ${formatReceiptDate(data.soldAt)}`);
  const note = statusNote(data);
  if (note) out.push(`*${note}*`);
  if (data.customerName) out.push(`For: ${data.customerName}`);
  out.push("");
  for (const line of data.lines) {
    out.push(`${line.name} — ${formatUsd(line.amountCents)}`);
    out.push(`   ${lineDetail(line).join(", ")}`);
  }
  out.push("");
  for (const row of summaryRows(data)) {
    out.push(row.strong ? `*${row.label}: ${row.value}*` : `${row.label}: ${row.value}`);
  }
  if (data.business.footer) out.push("", data.business.footer);
  if (data.business.phone) out.push(data.business.phone);
  return out.join("\n");
}

export function receiptHtml(data: ReceiptData): string {
  const e = escapeHtml;
  const note = statusNote(data);
  const lines = data.lines
    .map(
      (line) => `
      <tr><td class="name">${e(line.name)}</td><td class="amt">${e(formatUsd(line.amountCents))}</td></tr>
      <tr><td class="detail" colspan="2">${e(lineDetail(line).join(", "))}</td></tr>`,
    )
    .join("");
  const summary = summaryRows(data)
    .map(
      (row) =>
        `<tr class="${row.strong ? "strong" : ""}"><td>${e(row.label)}</td><td class="amt">${e(row.value)}</td></tr>`,
    )
    .join("");

  return `<!DOCTYPE html>
<html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<style>
  body { font-family: -apple-system, Roboto, "Segoe UI", sans-serif; color: #141414; margin: 0; padding: 24px; }
  .wrap { max-width: 380px; margin: 0 auto; }
  h1 { font-size: 22px; margin: 0; color: #5B2A86; }
  .muted { color: #5A4D54; font-size: 13px; margin: 2px 0; }
  .note { margin: 12px 0; padding: 6px 10px; border: 2px solid #C62828; color: #C62828; font-weight: 700; text-align: center; }
  table { width: 100%; border-collapse: collapse; margin-top: 12px; font-size: 14px; }
  td { padding: 2px 0; vertical-align: top; }
  .amt { text-align: right; white-space: nowrap; font-variant-numeric: tabular-nums; }
  .detail { color: #5A4D54; font-size: 12px; padding-bottom: 6px; }
  .summary { border-top: 1px solid #E4DADF; margin-top: 8px; }
  .strong td { font-weight: 700; font-size: 17px; padding: 6px 0; }
  .footer { margin-top: 18px; text-align: center; }
</style></head>
<body><div class="wrap">
  <h1>${e(data.business.name)}</h1>
  ${data.business.tagline ? `<p class="muted">${e(data.business.tagline)}</p>` : ""}
  <p class="muted">Receipt ${e(data.receiptNo)} · ${e(formatReceiptDate(data.soldAt))}</p>
  ${data.customerName ? `<p class="muted">For: ${e(data.customerName)}</p>` : ""}
  ${note ? `<div class="note">${e(note)}</div>` : ""}
  <table>${lines}</table>
  <table class="summary">${summary}</table>
  <div class="footer">
    ${data.business.footer ? `<p class="muted">${e(data.business.footer)}</p>` : ""}
    ${data.business.phone ? `<p class="muted">${e(data.business.phone)}</p>` : ""}
  </div>
</div></body></html>`;
}

/**
 * A Zimbabwean number in the international form WhatsApp wants ("0771 234 567" →
 * "263771234567"). Deliberately narrow: it handles the local 0-prefixed and the
 * international forms and returns null otherwise, because sending a receipt to
 * a "corrected" stranger is worse than asking.
 */
export function toWhatsAppNumber(phone: string, countryCode = "263"): string | null {
  const digits = phone.replace(/\D/g, "");
  if (digits.length < 9) return null;
  if (digits.startsWith("00")) return digits.slice(2);
  if (digits.startsWith(countryCode)) return digits;
  if (digits.startsWith("0")) return countryCode + digits.slice(1);
  if (phone.trim().startsWith("+")) return digits;
  return null;
}

/** Opens WhatsApp with the receipt text, to a number if we have one. */
export function whatsAppUrl(text: string, phone: string | null): string {
  const number = phone ? toWhatsAppNumber(phone) : null;
  const query = `text=${encodeURIComponent(text)}`;
  return number ? `whatsapp://send?phone=${number}&${query}` : `whatsapp://send?${query}`;
}
