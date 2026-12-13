/**
 * Receipt rendering — pure HTML string generation, no framework import.
 *
 * v1 has no Bluetooth thermal printer (DECISIONS.md ADR-009 supersedes ADR-002). The
 * app feeds this HTML to `expo-print` to generate a PDF on-device, offline, immediately
 * on sale/hire completion. Layout follows BRIEF §8: logo, business details, invoice
 * reference, date/time, cashier, line items, subtotal/tax/total, tender & change, hire
 * section with due date and deposit, return terms footer, thank-you line.
 *
 * A missing contact field (OQ22 — the mobile number is still contested) is omitted
 * from the printed header rather than guessed at (CLAUDE.md rule 2).
 */

import { safeImageDataUri } from "./html";
import { type Cents, formatZar } from "./money";

export interface ReceiptStore {
  readonly tradingName: string;
  readonly addressLine1: string | null;
  readonly addressLine2: string | null;
  readonly city: string | null;
  readonly postalCode: string | null;
  readonly phoneMobile: string | null;
  readonly phoneLandline: string | null;
  readonly email: string | null;
  readonly website: string | null;
  readonly registrationNumber: string | null;
  readonly vatNumber: string | null;
  readonly isVatRegistered: boolean;
  readonly logoDataUri: string | null;
  readonly receiptFooter: string | null;
}

export interface ReceiptLine {
  readonly description: string;
  readonly qty: number;
  readonly unitPriceCents: Cents;
  readonly discountCents: Cents;
  readonly lineTotalCents: Cents;
}

export interface ReceiptPayment {
  readonly method: "cash" | "card" | "eft" | "deposit_applied" | "account";
  readonly amountCents: Cents;
  readonly tenderedCents: Cents | null;
  readonly changeCents: Cents | null;
}

export interface ReceiptHireSection {
  readonly customerName: string;
  readonly customerPhone: string;
  /**
   * When to come and fetch it.
   *
   * Optional because a hire-return slip carries this block to show what was
   * settled, and nothing is being collected then. Set on a hire sale, where
   * the customer is walking out with a date to remember.
   */
  readonly collectionDate?: Date;
  readonly dueDate: Date;
  readonly depositTotalCents: Cents;
}

export interface ReceiptData {
  readonly store: ReceiptStore;
  /**
   * What this document is.
   *
   * A refund has to say so on its face. It was printed with "Receipt" at the
   * top and the word REFUND buried in a line description, so money going out
   * looked exactly like money coming in — to a customer, to a manager doing a
   * cash-up, and to anyone auditing the drawer later. Defaults to a sale
   * because that is what almost every one of these is.
   */
  readonly kind?: "sale" | "refund";
  readonly deviceReference: string;
  readonly serverInvoiceNo: number | null;
  readonly occurredAt: Date;
  readonly cashierName: string;
  readonly lines: readonly ReceiptLine[];
  readonly subtotalCents: Cents;
  readonly discountCents: Cents;
  readonly taxCents: Cents;
  readonly totalCents: Cents;
  readonly payments: readonly ReceiptPayment[];
  /**
   * Who this was sold to, when it's known. Optional because a walk-in cash sale
   * legitimately has no customer — and also the delivery target for sending the
   * receipt by WhatsApp or email.
   */
  readonly customer?: {
    readonly fullName: string;
    readonly phone: string;
    readonly email: string | null;
  };
  readonly hire: ReceiptHireSection | null;
  /**
   * A hire-return slip: deposit handed back this visit, shown as its own
   * informational line — it's money going out, not a `ReceiptPayment` (those are
   * all money/credit coming in, including `deposit_applied`) and it's deliberately
   * not folded into `totalCents`, which stays "what was charged this visit."
   */
  readonly depositRefundedCents?: Cents;
}

const PAYMENT_METHOD_LABEL: Record<ReceiptPayment["method"], string> = {
  cash: "Cash",
  card: "Card",
  eft: "EFT",
  deposit_applied: "Deposit applied",
  account: "On account",
};

/** Escapes text pulled from customer/staff input before it lands in the PDF's HTML source. */
function escapeHtml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function formatDateTime(date: Date, timeZone = "Africa/Johannesburg"): string {
  return new Intl.DateTimeFormat("en-ZA", {
    timeZone,
    year: "numeric",
    month: "short",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  }).format(date);
}

function formatDate(date: Date, timeZone = "Africa/Johannesburg"): string {
  return new Intl.DateTimeFormat("en-ZA", {
    timeZone,
    year: "numeric",
    month: "short",
    day: "2-digit",
  }).format(date);
}

function renderContactLine(store: ReceiptStore): string {
  // OQ22: the mobile number is contested across three sources. Print only what the
  // store record actually holds — never a guessed number — and print nothing here
  // at all if every contact field is still unset.
  const parts = [store.phoneMobile, store.phoneLandline, store.email, store.website]
    .filter((value): value is string => Boolean(value && value.trim().length > 0))
    .map(escapeHtml);
  return parts.length > 0 ? `<p class="contact">${parts.join(" &middot; ")}</p>` : "";
}

function renderAddress(store: ReceiptStore): string {
  const parts = [store.addressLine1, store.addressLine2, store.city, store.postalCode]
    .filter((value): value is string => Boolean(value && value.trim().length > 0))
    .map(escapeHtml);
  return parts.length > 0 ? `<p class="address">${parts.join(", ")}</p>` : "";
}

function renderRegistrationLines(store: ReceiptStore): string {
  const lines: string[] = [];
  if (store.registrationNumber) {
    lines.push(`Reg. No: ${escapeHtml(store.registrationNumber)}`);
  }
  if (store.isVatRegistered && store.vatNumber) {
    lines.push(`VAT No: ${escapeHtml(store.vatNumber)}`);
  }
  return lines.length > 0 ? `<p class="reg">${lines.join(" &middot; ")}</p>` : "";
}

function renderLines(lines: readonly ReceiptLine[]): string {
  return lines
    .map(
      (line) => `
        <tr>
          <td class="desc">${escapeHtml(line.description)}</td>
          <td class="qty">${line.qty}</td>
          <td class="amount">${formatZar(line.unitPriceCents)}</td>
          <td class="amount">${formatZar(line.lineTotalCents)}</td>
        </tr>`,
    )
    .join("");
}

function renderPayments(payments: readonly ReceiptPayment[]): string {
  return payments
    .map((payment) => {
      const rows = [
        `<div class="row"><span>${PAYMENT_METHOD_LABEL[payment.method]}</span><span>${formatZar(payment.amountCents)}</span></div>`,
      ];
      if (payment.method === "cash" && payment.tenderedCents !== null) {
        rows.push(
          `<div class="row"><span>Tendered</span><span>${formatZar(payment.tenderedCents)}</span></div>`,
        );
      }
      if (payment.method === "cash" && payment.changeCents !== null && payment.changeCents > 0) {
        rows.push(
          `<div class="row change"><span>Change</span><span>${formatZar(payment.changeCents)}</span></div>`,
        );
      }
      return rows.join("");
    })
    .join("");
}

function renderHireSection(hire: ReceiptHireSection): string {
  return `
    <section class="hire">
      <h2>Hire Agreement</h2>
      <div class="row"><span>Customer</span><span>${escapeHtml(hire.customerName)}</span></div>
      <div class="row"><span>Phone</span><span>${escapeHtml(hire.customerPhone)}</span></div>
      ${
        hire.collectionDate
          ? `<div class="row"><span>Collect on</span><span>${formatDate(hire.collectionDate)}</span></div>`
          : ""
      }
      <div class="row"><span>Due date</span><span>${formatDate(hire.dueDate)}</span></div>
      <div class="row"><span>Deposit held</span><span>${formatZar(hire.depositTotalCents)}</span></div>
      <p class="terms">
        Deposit is refundable in full on timely return of all items in good condition. Late
        returns, damage and loss are charged per the current hire policy — ask in-store for
        details.
      </p>
    </section>`;
}

/**
 * Renders a complete receipt as a standalone HTML document, ready for
 * `expo-print.printToFileAsync({ html })` or `expo-print.printAsync({ html })`.
 */
export function renderReceiptHtml(data: ReceiptData): string {
  const { store } = data;

  return `<!doctype html>
<html>
<head>
<meta charset="utf-8" />
<style>
  @page { margin: 16mm 12mm; }
  body { font-family: -apple-system, Helvetica, Arial, sans-serif; color: #12171A; font-size: 12px; }
  header { text-align: center; margin-bottom: 12px; }
  header img { max-height: 64px; margin-bottom: 8px; }
  h1 { font-size: 16px; margin: 0 0 4px; }
  .address, .contact, .reg { margin: 2px 0; color: #4F5D67; font-size: 11px; }
  .meta { margin: 12px 0; border-top: 1px solid #DCE3E7; border-bottom: 1px solid #DCE3E7; padding: 8px 0; }
  .meta .row { display: flex; justify-content: space-between; }
  table { width: 100%; border-collapse: collapse; margin: 12px 0; }
  th { text-align: left; font-size: 10px; text-transform: uppercase; color: #697A86; border-bottom: 1px solid #DCE3E7; padding-bottom: 4px; }
  td { padding: 4px 0; vertical-align: top; }
  td.qty, th.qty { text-align: center; width: 10%; }
  td.amount, th.amount { text-align: right; width: 22%; }
  .totals { margin-top: 8px; }
  .totals .row { display: flex; justify-content: space-between; padding: 2px 0; }
  .totals .grand { font-weight: 700; font-size: 14px; border-top: 1px solid #12171A; margin-top: 4px; padding-top: 6px; }
  .payments { margin-top: 12px; }
  .payments .row { display: flex; justify-content: space-between; padding: 2px 0; }
  .payments .change { font-weight: 700; }
  .hire { margin-top: 16px; border-top: 1px dashed #BCC7CE; padding-top: 8px; }
  .hire h2 { font-size: 13px; margin: 0 0 6px; }
  .hire .row { display: flex; justify-content: space-between; padding: 2px 0; }
  .hire .terms { font-size: 10px; color: #4F5D67; margin-top: 8px; }
  footer { margin-top: 20px; text-align: center; font-size: 10px; color: #697A86; }
</style>
</head>
<body>
  <header>
    ${safeImageDataUri(store.logoDataUri) ? `<img src="${safeImageDataUri(store.logoDataUri)}" alt="${escapeHtml(store.tradingName)}" />` : ""}
    <h1>${escapeHtml(store.tradingName)}</h1>
    ${renderAddress(store)}
    ${renderContactLine(store)}
    ${renderRegistrationLines(store)}
  </header>

  <div class="meta">
    <div class="row"><span>Receipt</span><span>${escapeHtml(data.deviceReference)}</span></div>
    ${data.serverInvoiceNo !== null ? `<div class="row"><span>Invoice</span><span>#${data.serverInvoiceNo}</span></div>` : ""}
    <div class="row"><span>Date</span><span>${formatDateTime(data.occurredAt)}</span></div>
    <div class="row"><span>Cashier</span><span>${escapeHtml(data.cashierName)}</span></div>
  </div>

  <table>
    <thead>
      <tr>
        <th>Item</th>
        <th class="qty">Qty</th>
        <th class="amount">Price</th>
        <th class="amount">Total</th>
      </tr>
    </thead>
    <tbody>
      ${renderLines(data.lines)}
    </tbody>
  </table>

  <div class="totals">
    <div class="row"><span>Subtotal</span><span>${formatZar(data.subtotalCents)}</span></div>
    ${data.discountCents > 0 ? `<div class="row"><span>Discount</span><span>-${formatZar(data.discountCents)}</span></div>` : ""}
    ${data.taxCents > 0 ? `<div class="row"><span>Tax</span><span>${formatZar(data.taxCents)}</span></div>` : ""}
    ${data.hire && data.hire.depositTotalCents > 0 ? `<div class="row"><span>Deposit</span><span>${formatZar(data.hire.depositTotalCents)}</span></div>` : ""}
    <div class="row grand"><span>Total</span><span>${formatZar(data.totalCents)}</span></div>
  </div>

  <div class="payments">
    ${renderPayments(data.payments)}
    ${data.depositRefundedCents && data.depositRefundedCents > 0 ? `<div class="row"><span>Deposit refunded</span><span>-${formatZar(data.depositRefundedCents)}</span></div>` : ""}
  </div>

  ${data.hire ? renderHireSection(data.hire) : ""}

  <footer>
    ${store.receiptFooter ? `<p>${escapeHtml(store.receiptFooter)}</p>` : ""}
    <p>Thank you for choosing ${escapeHtml(store.tradingName)}.</p>
  </footer>
</body>
</html>`;
}
