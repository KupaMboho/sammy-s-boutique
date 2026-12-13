/**
 * Quotations and invoices.
 *
 * A receipt says "this was paid". These two say something different and must not
 * be confused with it:
 *
 *   - a **quotation** is an offer. Nothing is owed, nothing is recorded against
 *     the customer, and it expires.
 *   - an **invoice** is a demand. Money is owed by a date, and the balance is
 *     what is left after any deposit.
 *
 * Both are documents rendered from an order, not new records — the order already
 * carries the figures (`quote_total_cents`, `deposit_paid_cents`,
 * `balance_due_cents`, `payment_terms_days`). Inventing an `invoices` table
 * would duplicate that and let the two disagree.
 *
 * Money arithmetic lives here rather than in a template, per CLAUDE.md, and is
 * tested.
 */

import { safeImageDataUri } from "./html";
import type { Cents } from "./money";
import { formatZar } from "./money";
import type { ReceiptStore } from "./receipt";

export interface DocumentLine {
  readonly description: string;
  readonly qty: number;
  readonly unitPriceCents: Cents;
  readonly lineTotalCents: Cents;
}

/**
 * An account a customer can pay into.
 *
 * Deliberately not on `ReceiptStore`, which every till receipt also carries: a
 * receipt is proof that money arrived, so account numbers on one are noise at
 * best. A quotation and an invoice ask for money, which is the only place these
 * belong.
 *
 * A branch may hold more than one — Florida banks with both Nedbank and Capitec
 * — so this is a list on the document, in the order the branch wants them read.
 */
export interface BankAccount {
  readonly bankName: string;
  readonly accountName: string;
  readonly accountNumber: string;
  readonly branchCode: string;
  /** "Cheque", "Savings". Null when the branch never stated one — not guessed. */
  readonly accountType: string | null;
}

export interface DocumentParty {
  readonly name: string;
  readonly phone: string | null;
  readonly email: string | null;
  /** Institution the order belongs to, when it is a bulk or account order. */
  readonly institution: string | null;
}

export interface QuotationData {
  readonly store: ReceiptStore;
  readonly reference: string;
  readonly issuedAt: Date;
  /** Null when the business has not set a validity period — see validUntil. */
  readonly validUntil: Date | null;
  readonly customer: DocumentParty;
  readonly lines: readonly DocumentLine[];
  /**
   * The line subtotal before anything is taken off or added on.
   *
   * Sent rather than summed from `lines` so the document states the figures the
   * order actually holds. A quotation that recomputes its own subtotal can
   * disagree with the order it came from, and the customer is holding the
   * disagreement.
   */
  readonly subtotalCents: Cents;
  /** Taken off the subtotal. Zero prints nothing — "Discount R0.00" reads as a refusal. */
  readonly discountCents: Cents;
  /** Added to it. Zero prints nothing, for the same reason. */
  readonly deliveryCents: Cents;
  readonly totalCents: Cents;
  readonly depositRequiredCents: Cents | null;
  /** Where to pay. Empty means the branch has none on file — see renderBanking. */
  readonly bankAccounts: readonly BankAccount[];
  readonly note: string | null;
}

export interface InvoiceData {
  readonly store: ReceiptStore;
  readonly reference: string;
  readonly issuedAt: Date;
  /** Null when the order carries no payment terms — then it is due on receipt. */
  readonly dueDate: Date | null;
  readonly paymentTermsDays: number | null;
  readonly customer: DocumentParty;
  readonly lines: readonly DocumentLine[];
  /**
   * The line subtotal before anything is taken off or added on.
   *
   * Sent rather than summed from `lines` so the document states the figures the
   * order actually holds. A quotation that recomputes its own subtotal can
   * disagree with the order it came from, and the customer is holding the
   * disagreement.
   */
  readonly subtotalCents: Cents;
  /** Taken off the subtotal. Zero prints nothing — "Discount R0.00" reads as a refusal. */
  readonly discountCents: Cents;
  /** Added to it. Zero prints nothing, for the same reason. */
  readonly deliveryCents: Cents;
  readonly totalCents: Cents;
  readonly depositPaidCents: Cents;
  readonly balanceDueCents: Cents;
  /** Where to pay. Empty means the branch has none on file — see renderBanking. */
  readonly bankAccounts: readonly BankAccount[];
  readonly note: string | null;
}

/**
 * How long a quotation stands. Confirmed by the owner 2026-09-02 (OQ29).
 *
 * A stated period is the point: without one a customer can return months later
 * holding a quote at last season's prices, and the shop has no ground to refuse
 * it. Named here rather than written into the template so there is one place to
 * change it — and so the number is visible to a reader asking "says who?".
 *
 * Company-wide, not per order. If a branch or an order type ever needs its own,
 * this becomes a setting rather than a constant.
 */
export const QUOTATION_VALIDITY_DAYS = 30;

export function quotationValidUntil(issuedAt: Date): Date {
  const until = new Date(issuedAt);
  until.setDate(until.getDate() + QUOTATION_VALIDITY_DAYS);
  return until;
}

/**
 * When an invoice falls due.
 *
 * No terms means due on receipt, not "no due date" — an invoice without a date
 * is one nobody chases. Returns null so the caller states that plainly rather
 * than this module inventing a period nobody agreed (OQ14 set 30 days as the
 * default for accounts, but an order may carry none).
 */
export function invoiceDueDate(issuedAt: Date, paymentTermsDays: number | null): Date | null {
  if (paymentTermsDays === null) return null;
  const due = new Date(issuedAt);
  due.setDate(due.getDate() + paymentTermsDays);
  return due;
}

/**
 * What is still owed once a deposit is taken into account.
 *
 * Never negative: an overpaid order owes nothing, and showing a negative balance
 * on an invoice reads as a demand for a refund. A credit is a separate
 * conversation, deliberately not modelled here.
 */
export function outstandingBalanceCents(totalCents: Cents, depositPaidCents: Cents): Cents {
  const balance = totalCents - depositPaidCents;
  return balance > 0 ? balance : 0;
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function formatDate(date: Date, timeZone = "Africa/Johannesburg"): string {
  return date.toLocaleDateString("en-ZA", { timeZone, day: "2-digit", month: "short", year: "numeric" });
}

function renderStoreHeader(store: ReceiptStore): string {
  const address = [store.addressLine1, store.addressLine2, store.city, store.postalCode]
    .filter((part): part is string => part !== null && part.trim() !== "")
    .map(escapeHtml)
    .join(", ");
  const contact = [store.phoneMobile, store.phoneLandline, store.email]
    .filter((part): part is string => part !== null && part.trim() !== "")
    .map(escapeHtml)
    .join(" · ");
  const registration = [
    store.registrationNumber ? `Reg ${escapeHtml(store.registrationNumber)}` : null,
    store.isVatRegistered && store.vatNumber ? `VAT ${escapeHtml(store.vatNumber)}` : null,
  ]
    .filter((part): part is string => part !== null)
    .join(" · ");

  return `
    <header>
      ${
        // The branch's own logo, embedded rather than linked — a quotation is
        // often produced on a tablet with no connection, and an <img src="http">
        // would be a broken box on the customer's copy.
        // Whitelisted, not escaped: see safeImageDataUri. A rejected logo
        // prints the document without one rather than failing it.
        safeImageDataUri(store.logoDataUri)
          ? `<img class="logo" src="${safeImageDataUri(store.logoDataUri)}" alt="${escapeHtml(store.tradingName)}" />`
          : ""
      }
      <h1>${escapeHtml(store.tradingName)}</h1>
      ${address ? `<p class="muted">${address}</p>` : ""}
      ${contact ? `<p class="muted">${contact}</p>` : ""}
      ${registration ? `<p class="muted">${registration}</p>` : ""}
    </header>`;
}

function renderParty(customer: DocumentParty): string {
  const parts = [customer.institution, customer.phone, customer.email]
    .filter((part): part is string => part !== null && part.trim() !== "")
    .map(escapeHtml)
    .join(" · ");
  return `
    <section class="party">
      <p class="label">For</p>
      <p class="name">${escapeHtml(customer.name)}</p>
      ${parts ? `<p class="muted">${parts}</p>` : ""}
    </section>`;
}

function renderLines(lines: readonly DocumentLine[]): string {
  const rows = lines
    .map(
      (line) => `
      <tr>
        <td>${escapeHtml(line.description)}</td>
        <td class="num">${line.qty}</td>
        <td class="num">${formatZar(line.unitPriceCents)}</td>
        <td class="num">${formatZar(line.lineTotalCents)}</td>
      </tr>`,
    )
    .join("");

  return `
    <table>
      <thead>
        <tr><th>Item</th><th class="num">Qty</th><th class="num">Unit</th><th class="num">Amount</th></tr>
      </thead>
      <tbody>${rows}</tbody>
    </table>`;
}

const STYLES = `
  body { font-family: -apple-system, Segoe UI, Roboto, sans-serif; color: #12171A; margin: 0; padding: 24px; }
  header h1 { font-size: 20px; margin: 0 0 4px; }
  /* Bounded on both axes so a tall or a wide logo both sit in the same band,
     and never push the document title onto a second page. */
  header img.logo { max-height: 56px; max-width: 260px; margin: 0 0 8px; display: block; }
  .muted { color: #4F5D67; font-size: 12px; margin: 2px 0; }
  .doc-title { font-size: 24px; font-weight: 600; margin: 24px 0 4px; }
  .party { margin: 20px 0; }
  .party .label { font-size: 11px; text-transform: uppercase; color: #697A86; margin: 0 0 2px; }
  .party .name { font-size: 15px; font-weight: 600; margin: 0; }
  table { width: 100%; border-collapse: collapse; margin-top: 16px; font-size: 13px; }
  th { text-align: left; border-bottom: 1px solid #DCE3E7; padding: 8px 4px; font-size: 11px; text-transform: uppercase; color: #697A86; }
  td { padding: 8px 4px; border-bottom: 1px solid #EDF1F3; }
  .num { text-align: right; }
  .totals { margin-top: 16px; margin-left: auto; width: 260px; font-size: 13px; }
  .totals div { display: flex; justify-content: space-between; padding: 4px 0; }
  .totals .grand { border-top: 2px solid #12171A; margin-top: 4px; padding-top: 8px; font-size: 15px; font-weight: 700; }
  .terms { margin-top: 28px; font-size: 12px; color: #4F5D67; }
  /* Kept together on one page: an account number split across a page break is
     how a customer pays the wrong reference. */
  .banking { margin-top: 28px; page-break-inside: avoid; }
  .banking .label { font-size: 11px; text-transform: uppercase; color: #697A86; margin: 0 0 6px; }
  .banking .accounts { display: flex; flex-wrap: wrap; gap: 12px; }
  .banking .account { flex: 1 1 220px; border: 1px solid #DCE3E7; border-radius: 6px; padding: 10px 12px; font-size: 12px; }
  .banking .account div { display: flex; justify-content: space-between; gap: 12px; padding: 2px 0; }
  .banking .account div span:first-child { color: #697A86; }
  .banking .account div span:last-child { font-weight: 600; text-align: right; }
  .note { margin-top: 16px; font-size: 12px; }
`;


/**
 * Subtotal, then what was taken off and added on, then the total.
 *
 * A zero discount or delivery prints nothing at all. "Discount R0.00" on a
 * customer's quotation reads as a refusal to give one, and "Delivery R0.00"
 * reads as a promise to deliver for free — both worse than silence.
 *
 * The subtotal only earns its line when something moved it. On an ordinary
 * quotation it would just repeat the total.
 */
function renderAdjustments(data: {
  readonly subtotalCents: Cents;
  readonly discountCents: Cents;
  readonly deliveryCents: Cents;
  readonly totalCents: Cents;
}): string {
  if (data.discountCents === 0 && data.deliveryCents === 0) return "";

  // The breakdown has to add up to the total, or it is worse than no
  // breakdown at all — a customer checking the arithmetic finds an error the
  // shop cannot explain.
  //
  // Orders raised before a delivery fee was folded into the order total do not
  // reconcile: the fee sat on the delivery row alone, so subtracting it
  // produces a subtotal that contradicts the line items printed above it. For
  // those, print no breakdown and let the lines and the total speak, which is
  // exactly what these documents did before discounts and delivery existed.
  if (data.subtotalCents - data.discountCents + data.deliveryCents !== data.totalCents) return "";
  return [
    `<div><span>Subtotal</span><span>${formatZar(data.subtotalCents)}</span></div>`,
    data.discountCents > 0
      ? `<div><span>Discount</span><span>-${formatZar(data.discountCents)}</span></div>`
      : "",
    data.deliveryCents > 0
      ? `<div><span>Delivery</span><span>${formatZar(data.deliveryCents)}</span></div>`
      : "",
  ].join("");
}

/**
 * Where to pay, and what to put in the reference field.
 *
 * The reference matters as much as the account number. Money that lands with
 * no reference is money somebody has to match to an order by hand, and a
 * customer who has paid but cannot be found is a gown that does not get
 * released.
 *
 * A branch with no accounts on file says so plainly rather than printing an
 * empty heading. Silence on a document that asks for money reads as an
 * oversight, and the customer is the one left guessing where to send it.
 */
function renderBanking(accounts: readonly BankAccount[], reference: string): string {
  if (accounts.length === 0) {
    return `
    <section class="banking">
      <p class="label">Banking details</p>
      <p class="muted">Not yet set for this branch — please contact us for payment details.</p>
    </section>`;
  }

  const blocks = accounts
    .map((account) => {
      const rows = [
        ["Bank", account.bankName],
        ["Account name", account.accountName],
        ["Account number", account.accountNumber],
        // Only when the branch stated one. An absent type is not "Cheque".
        ...(account.accountType ? [["Type", account.accountType]] : []),
        ["Branch code", account.branchCode],
      ]
        .map(
          ([label, value]) =>
            `<div><span>${escapeHtml(label as string)}</span><span>${escapeHtml(value as string)}</span></div>`,
        )
        .join("");
      return `<div class="account">${rows}</div>`;
    })
    .join("");

  return `
    <section class="banking">
      <p class="label">Banking details</p>
      <div class="accounts">${blocks}</div>
      <p class="muted">Please use <strong>${escapeHtml(reference)}</strong> as your payment reference.</p>
    </section>`;
}

export function renderQuotationHtml(data: QuotationData): string {
  return `<!doctype html><html><head><meta charset="utf-8"><style>${STYLES}</style></head><body>
    ${renderStoreHeader(data.store)}
    <p class="doc-title">Quotation</p>
    <p class="muted">${escapeHtml(data.reference)} · ${formatDate(data.issuedAt)}</p>
    ${renderParty(data.customer)}
    ${renderLines(data.lines)}
    <div class="totals">
      ${renderAdjustments(data)}
      <div><span>Total</span><span>${formatZar(data.totalCents)}</span></div>
      ${
        data.depositRequiredCents !== null
          ? `<div><span>Deposit to confirm</span><span>${formatZar(data.depositRequiredCents)}</span></div>`
          : ""
      }
    </div>
    <p class="terms">
      ${
        data.validUntil
          ? `Valid until ${formatDate(data.validUntil)}.`
          : // Said plainly rather than implying an indefinite offer, and rather
            // than inventing a validity period nobody agreed.
            "No validity period has been set for this quotation — confirm current pricing before accepting."
      }
      This is a quotation, not an invoice. Nothing is owed until the order is confirmed.
    </p>
    ${renderBanking(data.bankAccounts, data.reference)}
    ${data.note ? `<p class="note">${escapeHtml(data.note)}</p>` : ""}
  </body></html>`;
}

export function renderInvoiceHtml(data: InvoiceData): string {
  return `<!doctype html><html><head><meta charset="utf-8"><style>${STYLES}</style></head><body>
    ${renderStoreHeader(data.store)}
    <p class="doc-title">Invoice</p>
    <p class="muted">${escapeHtml(data.reference)} · ${formatDate(data.issuedAt)}</p>
    ${renderParty(data.customer)}
    ${renderLines(data.lines)}
    <div class="totals">
      ${renderAdjustments(data)}
      <div><span>Total</span><span>${formatZar(data.totalCents)}</span></div>
      <div><span>Deposit paid</span><span>${formatZar(data.depositPaidCents)}</span></div>
      <div class="grand"><span>Balance due</span><span>${formatZar(data.balanceDueCents)}</span></div>
    </div>
    <p class="terms">
      ${
        data.dueDate
          ? `Payable by ${formatDate(data.dueDate)}${data.paymentTermsDays !== null ? ` (${data.paymentTermsDays} days)` : ""}.`
          : "Due on receipt."
      }
    </p>
    ${renderBanking(data.bankAccounts, data.reference)}
    ${data.note ? `<p class="note">${escapeHtml(data.note)}</p>` : ""}
  </body></html>`;
}
