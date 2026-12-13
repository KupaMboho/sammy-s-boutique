import { describe, expect, it } from "vitest";
import {
  type ReceiptData,
  formatReceiptDate,
  formatShortDate,
  receiptHtml,
  receiptText,
  toWhatsAppNumber,
  whatsAppUrl,
} from "./receipt";

const data: ReceiptData = {
  business: {
    name: "Sammy's Boutique",
    tagline: "Nail supplies, delivered.",
    phone: "0771 234 567",
    footer: "Thank you!",
  },
  receiptNo: "P-0007",
  soldAt: "2026-12-13T12:05:00.000Z",
  status: "completed",
  customerName: "Tari <Salon>",
  lines: [
    {
      name: "BG Acrylic Brush",
      qty: 3,
      unitPriceCents: 200,
      multibuyDiscountCents: 100,
      lineDiscountCents: 50,
      amountCents: 450,
    },
    {
      name: "Gel & Base",
      qty: 1,
      unitPriceCents: 550,
      multibuyDiscountCents: 0,
      lineDiscountCents: 0,
      amountCents: 550,
    },
  ],
  subtotalCents: 1050,
  multibuyDiscountCents: 100,
  lineDiscountCents: 50,
  cartDiscountCents: 100,
  totalCents: 900,
  payments: [
    { method: "ecocash", amountCents: 500, tenderedCents: null, changeCents: null },
    { method: "cash", amountCents: 400, tenderedCents: 500, changeCents: 100 },
  ],
};

describe("receipt", () => {
  it("formats the date in Harare time (UTC+2)", () => {
    expect(formatReceiptDate("2026-12-13T12:05:00.000Z")).toBe("13 Dec 2026, 14:05");
    expect(formatShortDate("2026-12-13T23:30:00.000Z")).toBe("14 Dec 2026");
  });

  it("writes a WhatsApp text receipt", () => {
    expect(receiptText(data)).toBe(
      [
        "*Sammy's Boutique*",
        "Nail supplies, delivered.",
        "Receipt P-0007 · 13 Dec 2026, 14:05",
        "For: Tari <Salon>",
        "",
        "BG Acrylic Brush — $4.50",
        "   3 × $2.00, multi-buy −$1.00, discount −$0.50",
        "Gel & Base — $5.50",
        "   1 × $5.50",
        "",
        "Items: $11.50",
        "Multi-buy savings: −$1.00",
        "Item discounts: −$0.50",
        "Discount: −$1.00",
        "*Total: $9.00*",
        "EcoCash: $5.00",
        "Cash received: $5.00",
        "Change: $1.00",
        "",
        "Thank you!",
        "0771 234 567",
      ].join("\n"),
    );
  });

  it("marks voided and refunded receipts on their face", () => {
    const voided = receiptText({
      ...data,
      status: "voided",
      payments: [
        ...data.payments,
        { method: "cash", amountCents: -400, tenderedCents: null, changeCents: null },
      ],
    });
    expect(voided).toContain("*VOIDED*");
    expect(voided).toContain("Refunded (Cash): −$4.00");
    expect(receiptHtml({ ...data, status: "partially_refunded" })).toContain("PART REFUNDED");
  });

  it("escapes everything a person typed", () => {
    const html = receiptHtml(data);
    expect(html).toContain("Tari &lt;Salon&gt;");
    expect(html).toContain("Gel &amp; Base");
    expect(html).not.toContain("<Salon>");
    expect(html).toContain("Sammy&#39;s Boutique");
  });

  it("leaves out a missing phone, tagline and footer", () => {
    const bare = { ...data, business: { name: "S", tagline: null, phone: null, footer: null } };
    expect(receiptText(bare)).not.toContain("null");
    expect(receiptHtml(bare)).not.toContain("null");
  });
});

describe("WhatsApp", () => {
  it.each([
    ["0771 234 567", "263771234567"],
    ["+263 77 123 4567", "263771234567"],
    ["00263771234567", "263771234567"],
    ["+27 82 123 4567", "27821234567"],
    ["771234", null],
    ["", null],
    ["771234567", null],
  ])("%s → %s", (input, expected) => {
    expect(toWhatsAppNumber(input)).toBe(expected);
  });

  it("builds the share link", () => {
    expect(whatsAppUrl("Hi & bye", null)).toBe("whatsapp://send?text=Hi%20%26%20bye");
    expect(whatsAppUrl("Hi", "0771 234 567")).toBe("whatsapp://send?phone=263771234567&text=Hi");
  });
});

describe("lay-by and credit receipts", () => {
  const layby: ReceiptData = {
    ...data,
    kind: "layby",
    status: "open",
    payments: [{ method: "cash", amountCents: 300, tenderedCents: null, changeCents: null }],
    balanceCents: 600,
    dueDate: "2026-12-31",
  };

  it("an open lay-by says the goods are held and what's left to pay", () => {
    const text = receiptText(layby);
    expect(text).toContain("LAY-BY: GOODS HELD UNTIL PAID");
    expect(text).toContain("*Still to pay: $6.00*");
    expect(text).toContain("Due by: 31 Dec 2026");
    expect(receiptHtml(layby)).toContain("LAY-BY: GOODS HELD UNTIL PAID");
  });

  it("a paid-up credit sale says so and shows nothing to pay", () => {
    const text = receiptText({ ...layby, kind: "credit", status: "completed", balanceCents: 0 });
    expect(text).toContain("CREDIT SALE: PAID");
    expect(text).toContain("*Still to pay: $0.00*");
    expect(text).not.toContain("Due by");
  });

  it("an ordinary sale is unchanged", () => {
    expect(receiptText(data)).not.toContain("Still to pay");
  });
});
