import { describe, expect, it } from "vitest";
import { formatZar } from "./money";
import {
  QUOTATION_VALIDITY_DAYS,
  type BankAccount,
  type InvoiceData,
  type QuotationData,
  invoiceDueDate,
  outstandingBalanceCents,
  renderInvoiceHtml,
  quotationValidUntil,
  renderQuotationHtml,
} from "./documents";
import type { ReceiptStore } from "./receipt";

const store: ReceiptStore = {
  tradingName: "EBC GOWNS FLORIDA",
  addressLine1: "28 Goldman Street",
  addressLine2: "Florida",
  city: "Roodepoort",
  postalCode: "1710",
  phoneMobile: "065 500 8302",
  phoneLandline: "010 500 8302",
  email: "florida@ebcgowns.co.za",
  website: "www.ebcgowns.co.za",
  registrationNumber: null,
  vatNumber: null,
  isVatRegistered: false,
  logoDataUri: null,
  receiptFooter: null,
};

const lines = [
  { description: "Bachelor Gown — 42 — Cambridge — Polyester", qty: 2, unitPriceCents: 25000, lineTotalCents: 50000 },
];

const customer = { name: "K. Mboho", phone: "065 500 8302", email: null, institution: null };

describe("quotationValidUntil", () => {
  it("stands for 30 days from issue (OQ29)", () => {
    expect(QUOTATION_VALIDITY_DAYS).toBe(30);
    const until = quotationValidUntil(new Date("2026-09-02T10:00:00Z"));
    expect(until.toISOString().slice(0, 10)).toBe("2026-10-02");
  });

  it("crosses a month end correctly", () => {
    expect(quotationValidUntil(new Date("2026-01-31T00:00:00Z")).toISOString().slice(0, 10)).toBe("2026-03-02");
  });
});

describe("invoiceDueDate", () => {
  it("adds the payment terms to the issue date", () => {
    const due = invoiceDueDate(new Date("2026-09-02T10:00:00Z"), 30);
    expect(due?.toISOString().slice(0, 10)).toBe("2026-10-02");
  });

  it("returns null when no terms are set, so the caller says 'due on receipt'", () => {
    // Not a distant date, and not silently 30 days: an invoice with an invented
    // period is one the customer can argue with.
    expect(invoiceDueDate(new Date("2026-09-02"), null)).toBeNull();
  });

  it("handles terms that cross a month end", () => {
    const due = invoiceDueDate(new Date("2026-01-31T00:00:00Z"), 30);
    expect(due?.toISOString().slice(0, 10)).toBe("2026-03-02");
  });
});

describe("outstandingBalanceCents", () => {
  it("subtracts the deposit", () => {
    expect(outstandingBalanceCents(50000, 20000)).toBe(30000);
  });

  it("is zero, never negative, when overpaid", () => {
    // A negative balance on an invoice reads as a demand for a refund. A credit
    // is a different conversation and is not modelled here.
    expect(outstandingBalanceCents(50000, 60000)).toBe(0);
  });

  it("is the full total when nothing has been paid", () => {
    expect(outstandingBalanceCents(50000, 0)).toBe(50000);
  });
});

describe("renderQuotationHtml", () => {
  const base: QuotationData = {
    store,
    reference: "Q-001",
    issuedAt: new Date("2026-09-02T10:00:00Z"),
    validUntil: new Date("2026-09-30T10:00:00Z"),
    customer,
    lines,
    subtotalCents: 50000,
    discountCents: 0,
    deliveryCents: 0,
    totalCents: 50000,
    depositRequiredCents: 25000,
    bankAccounts: [],
    note: null,
  };

  it("is titled a quotation and says nothing is owed", () => {
    const html = renderQuotationHtml(base);
    expect(html).toContain("Quotation");
    expect(html).toContain("Nothing is owed until the order is confirmed");
    // The distinction that matters: it must never read as a demand.
    expect(html).not.toContain("Balance due");
  });

  it("says so plainly when no validity period is set", () => {
    const html = renderQuotationHtml({ ...base, validUntil: null });
    expect(html).toContain("No validity period has been set");
  });

  it("escapes customer-supplied text", () => {
    const html = renderQuotationHtml({
      ...base,
      customer: { ...customer, name: '<script>alert("x")</script>' },
    });
    expect(html).not.toContain("<script>");
    expect(html).toContain("&lt;script&gt;");
  });
});

describe("renderInvoiceHtml", () => {
  const base: InvoiceData = {
    store,
    reference: "INV-001",
    issuedAt: new Date("2026-09-02T10:00:00Z"),
    dueDate: new Date("2026-10-02T10:00:00Z"),
    paymentTermsDays: 30,
    customer,
    lines,
    subtotalCents: 50000,
    discountCents: 0,
    deliveryCents: 0,
    totalCents: 50000,
    depositPaidCents: 20000,
    balanceDueCents: 30000,
    bankAccounts: [],
    note: null,
  };

  it("shows the balance due and the terms", () => {
    const html = renderInvoiceHtml(base);
    expect(html).toContain("Invoice");
    expect(html).toContain("Balance due");
    expect(html).toContain("30 days");
  });

  it("says due on receipt when there are no terms", () => {
    const html = renderInvoiceHtml({ ...base, dueDate: null, paymentTermsDays: null });
    expect(html).toContain("Due on receipt");
  });

  it("renders zero amounts rather than omitting them", () => {
    // A deposit line of R0.00 is information; a missing line looks like an
    // oversight and invites a phone call.
    const html = renderInvoiceHtml({ ...base, depositPaidCents: 0, balanceDueCents: 50000 });
    expect(html).toContain("Deposit paid");
  });
});

describe("the branch logo", () => {
  const LOGO = "data:image/png;base64,iVBORw0KGgo=";

  const quotationFor = (logoDataUri: string | null): QuotationData => ({
    store: { ...store, logoDataUri },
    reference: "Q-LOGO",
    issuedAt: new Date("2026-09-10T10:00:00Z"),
    validUntil: new Date("2026-10-10T10:00:00Z"),
    customer,
    lines,
    subtotalCents: 50000,
    discountCents: 0,
    deliveryCents: 0,
    totalCents: 50000,
    depositRequiredCents: 0,
    bankAccounts: [],
    note: null,
  });

  const invoiceFor = (logoDataUri: string | null): InvoiceData => ({
    store: { ...store, logoDataUri },
    reference: "INV-LOGO",
    issuedAt: new Date("2026-09-10T10:00:00Z"),
    dueDate: new Date("2026-10-10T10:00:00Z"),
    paymentTermsDays: 30,
    customer,
    lines,
    subtotalCents: 50000,
    discountCents: 0,
    deliveryCents: 0,
    totalCents: 50000,
    depositPaidCents: 0,
    balanceDueCents: 50000,
    bankAccounts: [],
    note: null,
  });

  it("embeds the logo on a quotation", () => {
    expect(renderQuotationHtml(quotationFor(LOGO))).toContain(`src="${LOGO}"`);
  });

  it("embeds it on an invoice too", () => {
    expect(renderInvoiceHtml(invoiceFor(LOGO))).toContain(`src="${LOGO}"`);
  });

  it("falls back to the trading name when a branch has no logo", () => {
    // Three of four branches have none yet, and a document with a broken image
    // box is worse than one with a plain heading.
    const html = renderQuotationHtml(quotationFor(null));
    expect(html).not.toContain("<img");
    expect(html).toContain(store.tradingName);
  });

  it("never emits a linked image — an offline document must not fetch", () => {
    expect(renderQuotationHtml(quotationFor(LOGO))).not.toMatch(/<img[^>]+src="https?:/);
  });
});

describe("a quotation shows what was taken off and added on", () => {
  function quotationWith(overrides: Partial<QuotationData>): string {
    return renderQuotationHtml({
      store,
      reference: "ORD-20260919-001",
      issuedAt: new Date("2026-09-19T10:00:00Z"),
      validUntil: new Date("2026-10-19T10:00:00Z"),
      customer: { name: "Wits Alumni Office", phone: "0111234567", email: null, institution: "Wits" },
      lines: [{ description: "Degree Gown", qty: 40, unitPriceCents: 80_000, lineTotalCents: 3_200_000 }],
      subtotalCents: 3_200_000,
      discountCents: 0,
      deliveryCents: 0,
      totalCents: 3_200_000,
      depositRequiredCents: null,
      bankAccounts: [],
    note: null,
      ...overrides,
    });
  }

  it("shows a negotiated discount rather than burying it in the unit price", () => {
    // The alternative was editing forty unit prices, which loses both what a
    // gown costs and what the shop gave away.
    const html = quotationWith({ discountCents: 200_000, totalCents: 3_000_000 });
    expect(html).toContain("Subtotal");
    expect(html).toContain("Discount");
    expect(html).toContain(`-${formatZar(200_000)}`);
    expect(html).toContain(formatZar(3_000_000));
  });

  it("shows delivery as its own line", () => {
    const html = quotationWith({ deliveryCents: 11_000, totalCents: 3_211_000 });
    expect(html).toContain("Delivery");
    expect(html).toContain(formatZar(11_000));
  });

  it("shows both, and a subtotal to make the arithmetic followable", () => {
    const html = quotationWith({ discountCents: 200_000, deliveryCents: 11_000, totalCents: 3_011_000 });
    expect(html).toContain("Subtotal");
    expect(html).toContain("Discount");
    expect(html).toContain("Delivery");
  });

  it("stays silent when there is neither", () => {
    // "Discount R0.00" reads as a refusal and "Delivery R0.00" as a promise to
    // deliver free; the subtotal alone would just repeat the total.
    const html = quotationWith({});
    expect(html).not.toContain("Discount");
    expect(html).not.toContain("Delivery");
    expect(html).not.toContain("Subtotal");
  });
});

describe("banking details on a document that asks for money", () => {
  // The two accounts EBC GOWNS FLORIDA actually banks with.
  const nedbank: BankAccount = {
    bankName: "Nedbank",
    accountName: "EBC HOLDINGS (PTY) LTD",
    accountNumber: "1149939230",
    branchCode: "12340500",
    accountType: null,
  };
  const capitec: BankAccount = {
    bankName: "Capitec",
    accountName: "EBC HOLDINGS (PTY) LTD",
    accountNumber: "1051321166",
    branchCode: "450105",
    accountType: null,
  };
  const fnb: BankAccount = {
    bankName: "First National Bank (FNB)",
    accountName: "EBC HOLDINGS (PTY) LTD",
    accountNumber: "62835404013",
    branchCode: "250545",
    accountType: "Cheque",
  };

  const quotation = (bankAccounts: readonly BankAccount[]): string =>
    renderQuotationHtml({
      store,
      reference: "ORD-20260921-001",
      issuedAt: new Date("2026-09-21T10:00:00Z"),
      validUntil: new Date("2026-10-21T10:00:00Z"),
      customer,
      lines,
      subtotalCents: 50000,
      discountCents: 0,
      deliveryCents: 0,
      totalCents: 50000,
      depositRequiredCents: 0,
      bankAccounts,
      note: null,
    });

  const invoice = (bankAccounts: readonly BankAccount[]): string =>
    renderInvoiceHtml({
      store,
      reference: "ORD-20260921-002",
      issuedAt: new Date("2026-09-21T10:00:00Z"),
      dueDate: null,
      paymentTermsDays: null,
      customer,
      lines,
      subtotalCents: 50000,
      discountCents: 0,
      deliveryCents: 0,
      totalCents: 50000,
      depositPaidCents: 0,
      balanceDueCents: 50000,
      bankAccounts,
      note: null,
    });

  it("prints every account a branch banks with, not just the first", () => {
    // Florida takes payment into two. Printing one would send half the
    // customers to an account the shop did not offer them.
    const html = quotation([nedbank, capitec]);
    expect(html).toContain("1149939230");
    expect(html).toContain("1051321166");
    expect(html).toContain("12340500");
    expect(html).toContain("450105");
  });

  it("keeps the accounts in the order the branch gave them", () => {
    const html = quotation([nedbank, capitec]);
    expect(html.indexOf("Nedbank")).toBeLessThan(html.indexOf("Capitec"));
  });

  it("prints the account type only when the branch stated one", () => {
    // FNB is a cheque account and says so; Nedbank was given without a type,
    // and "Cheque" is not a safe guess to print on a customer's document.
    expect(invoice([fnb])).toContain("Cheque");
    expect(invoice([nedbank])).not.toContain("Cheque");
  });

  it("tells the customer what reference to use", () => {
    // Money landing with no reference is money somebody matches to an order by
    // hand — and a customer who has paid but cannot be found is a gown that
    // does not get released.
    expect(invoice([fnb])).toContain("ORD-20260921-002");
    expect(quotation([nedbank])).toContain("ORD-20260921-001");
  });

  it("appears on both documents, because both ask for money", () => {
    expect(quotation([nedbank])).toContain("Banking details");
    expect(invoice([fnb])).toContain("Banking details");
  });

  it("says so plainly when a branch has none on file", () => {
    // THE GOWN LINK has given none. Silence on a document asking for money
    // reads as an oversight and leaves the customer guessing where to send it.
    const html = invoice([]);
    expect(html).toContain("Banking details");
    expect(html).toContain("Not yet set for this branch");
  });

  it("escapes account details rather than trusting them into the page", () => {
    const html = invoice([{ ...fnb, accountName: 'EBC <script>alert("x")</script>' }]);
    expect(html).not.toContain("<script>");
    expect(html).toContain("&lt;script&gt;");
  });
});

describe("the totals breakdown has to add up", () => {
  const doc = (over: Partial<InvoiceData>): string =>
    renderInvoiceHtml({
      store,
      reference: "ORD-20260910-002",
      issuedAt: new Date("2026-09-21T10:00:00Z"),
      dueDate: null,
      paymentTermsDays: null,
      customer,
      lines: [{ description: "Degree Gown", qty: 1, unitPriceCents: 110_000, lineTotalCents: 110_000 }],
      subtotalCents: 110_000,
      discountCents: 0,
      deliveryCents: 11_000,
      totalCents: 121_000,
      depositPaidCents: 0,
      balanceDueCents: 121_000,
      bankAccounts: [],
      note: null,
      ...over,
    });

  it("prints the breakdown when it reconciles", () => {
    expect(doc({})).toContain("Subtotal");
    expect(doc({})).toContain("Delivery");
  });

  it("prints no breakdown when it would contradict the lines", () => {
    // A real order: ORD-20260910-002 was raised before a delivery fee was
    // folded into the order total, so the fee sits on the delivery row alone.
    // Subtracting it gives a subtotal of R990 under line items that add up to
    // R1 100 — an error the shop cannot explain to a customer checking it.
    // The lines and the total still print, as they did before discounts and
    // delivery existed.
    const html = doc({ totalCents: 110_000, balanceDueCents: 110_000 });
    expect(html).not.toContain("Subtotal");
    expect(html).not.toContain("Delivery");
    expect(html).toContain(formatZar(110_000));
  });

  it("still prints nothing when there is nothing to adjust", () => {
    const html = doc({ deliveryCents: 0, totalCents: 110_000, balanceDueCents: 110_000 });
    expect(html).not.toContain("Subtotal");
  });
});
