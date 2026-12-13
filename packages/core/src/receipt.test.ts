import { describe, expect, it } from "vitest";
import { type ReceiptData, type ReceiptStore, renderReceiptHtml } from "./receipt";

function store(overrides: Partial<ReceiptStore> = {}): ReceiptStore {
  return {
    tradingName: "EBC Gowns",
    addressLine1: "28 Goldman Street",
    addressLine2: "Florida",
    city: "Roodepoort",
    postalCode: "1710",
    phoneMobile: null,
    phoneLandline: "010 500 8302",
    email: "florida@ebcgowns.co.za",
    website: "www.ebcgowns.co.za",
    registrationNumber: null,
    vatNumber: null,
    isVatRegistered: false,
    logoDataUri: null,
    receiptFooter: null,
    ...overrides,
  };
}

function receipt(overrides: Partial<ReceiptData> = {}): ReceiptData {
  return {
    store: store(),
    deviceReference: "EBC-TAB1-260310-0001",
    serverInvoiceNo: null,
    occurredAt: new Date("2026-03-10T10:00:00Z"),
    cashierName: "Thandi",
    lines: [
      {
        description: "Bachelor Gown, Size L",
        qty: 1,
        unitPriceCents: 25_000,
        discountCents: 0,
        lineTotalCents: 25_000,
      },
    ],
    subtotalCents: 25_000,
    discountCents: 0,
    taxCents: 0,
    totalCents: 25_000,
    payments: [{ method: "cash", amountCents: 25_000, tenderedCents: 30_000, changeCents: 5_000 }],
    hire: null,
    ...overrides,
  };
}

describe("renderReceiptHtml", () => {
  it("produces a well-formed HTML document", () => {
    const html = renderReceiptHtml(receipt());
    expect(html).toMatch(/^<!doctype html>/);
    expect(html).toContain("<html>");
    expect(html).toContain("</html>");
  });

  it("includes the device reference always, and the server invoice number only when assigned", () => {
    const beforeSync = renderReceiptHtml(receipt({ serverInvoiceNo: null }));
    expect(beforeSync).toContain("EBC-TAB1-260310-0001");
    expect(beforeSync).not.toContain("Invoice");

    const afterSync = renderReceiptHtml(receipt({ serverInvoiceNo: 42 }));
    expect(afterSync).toContain("#42");
  });

  it("omits a contact field entirely rather than printing an empty value (OQ22)", () => {
    const html = renderReceiptHtml(
      receipt({ store: store({ phoneMobile: null, phoneLandline: null, email: null, website: null }) }),
    );
    expect(html).not.toContain('class="contact"');
  });

  it("prints whatever contact fields are actually set", () => {
    const html = renderReceiptHtml(receipt({ store: store({ phoneMobile: "065 500 8302" }) }));
    expect(html).toContain("065 500 8302");
    expect(html).toContain("010 500 8302");
  });

  it("omits VAT number when the store is not VAT-registered, even if one is on file", () => {
    const html = renderReceiptHtml(
      receipt({ store: store({ isVatRegistered: false, vatNumber: "4123456789" }) }),
    );
    expect(html).not.toContain("VAT No");
  });

  it("shows the VAT number when the store is VAT-registered", () => {
    const html = renderReceiptHtml(
      receipt({ store: store({ isVatRegistered: true, vatNumber: "4123456789" }) }),
    );
    expect(html).toContain("VAT No");
    expect(html).toContain("4123456789");
  });

  it("shows tendered and change only for cash payments", () => {
    const cash = renderReceiptHtml(
      receipt({ payments: [{ method: "cash", amountCents: 25_000, tenderedCents: 30_000, changeCents: 5_000 }] }),
    );
    expect(cash).toContain("Tendered");
    expect(cash).toContain("Change");

    const card = renderReceiptHtml(
      receipt({ payments: [{ method: "card", amountCents: 25_000, tenderedCents: null, changeCents: null }] }),
    );
    expect(card).not.toContain("Tendered");
    expect(card).not.toContain("Change");
  });

  it("omits the change row when change is zero", () => {
    const html = renderReceiptHtml(
      receipt({ payments: [{ method: "cash", amountCents: 25_000, tenderedCents: 25_000, changeCents: 0 }] }),
    );
    expect(html).not.toContain("Change");
  });

  it("renders a hire section with due date and deposit when present", () => {
    const html = renderReceiptHtml(
      receipt({
        hire: {
          customerName: "Naledi Dlamini",
          customerPhone: "071 234 5678",
          dueDate: new Date("2026-03-15T00:00:00Z"),
          depositTotalCents: 25_000,
        },
      }),
    );
    expect(html).toContain("Hire Agreement");
    expect(html).toContain("Naledi Dlamini");
    expect(html.replace(/\u00A0/g, " ")).toContain("R 250,00");
  });

  it("omits the hire section for a plain sale", () => {
    const html = renderReceiptHtml(receipt({ hire: null }));
    expect(html).not.toContain("Hire Agreement");
  });

  it("adds a Deposit row to the totals block for a hire receipt, so subtotal+tax+deposit reads as total", () => {
    const html = renderReceiptHtml(
      receipt({
        subtotalCents: 15_000,
        taxCents: 0,
        totalCents: 40_000,
        hire: {
          customerName: "Naledi Dlamini",
          customerPhone: "071 234 5678",
          dueDate: new Date("2026-03-15T00:00:00Z"),
          depositTotalCents: 25_000,
        },
      }),
    );
    const normalized = html.replace(/\u00A0/g, " ");
    expect(normalized).toContain("<span>Deposit</span><span>R 250,00</span>");
    expect(normalized).toContain("<span>Total</span><span>R 400,00</span>");
  });

  it("omits the Deposit row from totals for a plain sale (no hire section at all)", () => {
    const html = renderReceiptHtml(receipt({ hire: null }));
    expect(html).not.toContain("<span>Deposit</span>");
  });

  it("shows a deposit refund on a hire-return slip, without folding it into the total", () => {
    const html = renderReceiptHtml(receipt({ totalCents: 20_000, depositRefundedCents: 25_000 }));
    const normalized = html.replace(/\u00A0/g, " ");
    expect(normalized).toContain("<span>Deposit refunded</span><span>-R 250,00</span>");
    expect(normalized).toContain("<span>Total</span><span>R 200,00</span>");
  });

  it("omits the deposit-refunded row when nothing was refunded", () => {
    const html = renderReceiptHtml(receipt({ depositRefundedCents: 0 }));
    expect(html).not.toContain("Deposit refunded");
  });

  it("escapes a customer name that contains HTML-significant characters", () => {
    const html = renderReceiptHtml(
      receipt({
        hire: {
          customerName: '<script>alert(1)</script>',
          customerPhone: "071 234 5678",
          dueDate: new Date("2026-03-15T00:00:00Z"),
          depositTotalCents: 25_000,
        },
      }),
    );
    expect(html).not.toContain("<script>alert(1)</script>");
    expect(html).toContain("&lt;script&gt;");
  });

  it("escapes a line description", () => {
    const html = renderReceiptHtml(
      receipt({
        lines: [
          {
            description: "Gown & Sash <Size L>",
            qty: 1,
            unitPriceCents: 25_000,
            discountCents: 0,
            lineTotalCents: 25_000,
          },
        ],
      }),
    );
    expect(html).toContain("Gown &amp; Sash &lt;Size L&gt;");
  });

  it("shows a discount row only when a discount was applied", () => {
    const withDiscount = renderReceiptHtml(receipt({ discountCents: 5_000, totalCents: 20_000 }));
    expect(withDiscount).toContain("Discount");

    const withoutDiscount = renderReceiptHtml(receipt({ discountCents: 0 }));
    expect(withoutDiscount).not.toContain("Discount");
  });

  it("renders every line item", () => {
    const html = renderReceiptHtml(
      receipt({
        lines: [
          { description: "Bachelor Gown, Size L", qty: 1, unitPriceCents: 25_000, discountCents: 0, lineTotalCents: 25_000 },
          { description: "Mortar Board", qty: 1, unitPriceCents: 5_000, discountCents: 0, lineTotalCents: 5_000 },
        ],
      }),
    );
    expect(html).toContain("Bachelor Gown, Size L");
    expect(html).toContain("Mortar Board");
  });
});
