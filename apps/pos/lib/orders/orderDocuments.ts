import * as Print from "expo-print";
import * as Sharing from "expo-sharing";
import {
  type BankAccount,
  type DocumentLine,
  type DocumentParty,
  invoiceDueDate,
  outstandingBalanceCents,
  quotationValidUntil,
  renderInvoiceHtml,
  renderQuotationHtml,
} from "@sammys/core";
import type { ReceiptStore } from "@sammys/core";

/**
 * Quotations and invoices from the tablet.
 *
 * Same two verbs as a receipt (ADR-009): print through Android's own framework,
 * or share the PDF through the OS sheet — WhatsApp, Gmail, whatever the cashier
 * has. No thermal printer, no server-side email.
 *
 * The renderers live in packages/core and are shared with the admin portal, so a
 * quotation handed over the counter and one emailed from the office are the same
 * document. Two templates would drift, and the first anyone would know is a
 * customer holding a total that does not match.
 */

export interface OrderDocumentInput {
  readonly store: ReceiptStore;
  readonly reference: string;
  readonly customerName: string;
  readonly customerPhone: string | null;
  readonly institution: string | null;
  readonly lines: readonly DocumentLine[];
  readonly quoteTotalCents: number;
  /** The lines before the discount comes off and delivery goes on. */
  readonly subtotalCents: number;
  readonly discountCents: number;
  readonly deliveryCents: number;
  readonly depositPaidCents: number;
  readonly paymentTermsDays: number | null;
  /** Where the customer pays. Empty says so on the document rather than going silent. */
  readonly bankAccounts: readonly BankAccount[];
}

function party(input: OrderDocumentInput): DocumentParty {
  return {
    name: input.customerName,
    phone: input.customerPhone,
    email: null,
    institution: input.institution,
  };
}

function quotationHtml(input: OrderDocumentInput): string {
  const issuedAt = new Date();
  return renderQuotationHtml({
    store: input.store,
    reference: input.reference,
    issuedAt,
    validUntil: quotationValidUntil(issuedAt),
    customer: party(input),
    lines: input.lines,
    subtotalCents: input.subtotalCents,
    discountCents: input.discountCents,
    deliveryCents: input.deliveryCents,
    totalCents: input.quoteTotalCents,
    // Only stated when a deposit has actually been taken. Printing "deposit to
    // confirm: R0.00" on an order that needs none reads as a demand for nothing.
    depositRequiredCents: input.depositPaidCents > 0 ? input.depositPaidCents : null,
    bankAccounts: input.bankAccounts,
    note: null,
  });
}

function invoiceHtml(input: OrderDocumentInput): string {
  const issuedAt = new Date();
  return renderInvoiceHtml({
    store: input.store,
    reference: input.reference,
    issuedAt,
    dueDate: invoiceDueDate(issuedAt, input.paymentTermsDays),
    paymentTermsDays: input.paymentTermsDays,
    customer: party(input),
    lines: input.lines,
    subtotalCents: input.subtotalCents,
    discountCents: input.discountCents,
    deliveryCents: input.deliveryCents,
    totalCents: input.quoteTotalCents,
    depositPaidCents: input.depositPaidCents,
    balanceDueCents: outstandingBalanceCents(input.quoteTotalCents, input.depositPaidCents),
    bankAccounts: input.bankAccounts,
    note: null,
  });
}

export async function printOrderDocument(kind: "quotation" | "invoice", input: OrderDocumentInput): Promise<void> {
  const html = kind === "quotation" ? quotationHtml(input) : invoiceHtml(input);
  await Print.printAsync({ html });
}

export async function shareOrderDocument(kind: "quotation" | "invoice", input: OrderDocumentInput): Promise<void> {
  const html = kind === "quotation" ? quotationHtml(input) : invoiceHtml(input);
  const { uri } = await Print.printToFileAsync({ html });
  if (!(await Sharing.isAvailableAsync())) {
    throw new Error("Sharing is not available on this device");
  }
  await Sharing.shareAsync(uri, {
    mimeType: "application/pdf",
    dialogTitle: kind === "quotation" ? "Share quotation" : "Share invoice",
  });
}
