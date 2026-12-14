import { describe, expect, it } from "vitest";
import {
  canRefund,
  canVoid,
  cleanReason,
  formatReceiptNo,
  nextReceiptSeq,
  planRefund,
  refundAmountCents,
  voidReversals,
} from "./sales";

describe("receipt numbers", () => {
  it("pads the per-device sequence", () => {
    expect(formatReceiptNo("P", 1)).toBe("P-0001");
    expect(formatReceiptNo("T", 42)).toBe("T-0042");
    expect(formatReceiptNo("P", 12345)).toBe("P-12345");
    expect(() => formatReceiptNo("P", 0)).toThrow();
  });
});

describe("void", () => {
  it("only a completed, unrefunded sale can be voided", () => {
    expect(canVoid("completed")).toBe(true);
    expect(canVoid("partially_refunded")).toBe(false);
    expect(canVoid("voided")).toBe(false);
    expect(canRefund("completed")).toBe(true);
    expect(canRefund("partially_refunded")).toBe(true);
    expect(canRefund("refunded")).toBe(false);
    expect(canRefund("voided")).toBe(false);
  });

  it("reverses each payment method once", () => {
    expect(
      voidReversals([
        { method: "ecocash", amountCents: 1000 },
        { method: "cash", amountCents: 350 },
      ]),
    ).toEqual([
      { method: "ecocash", amountCents: -1000 },
      { method: "cash", amountCents: -350 },
    ]);
    expect(voidReversals([])).toEqual([]);
  });

  it("needs a real reason", () => {
    expect(cleanReason("  rang   up twice ")).toBe("rang up twice");
    expect(cleanReason("x")).toBe(null);
    expect(cleanReason("   ")).toBe(null);
  });
});

describe("refunds", () => {
  const three = { saleLineId: "L1", soldQty: 3, refundedQty: 0, lineTotalCents: 500 };

  it("apportions a line in pieces that add up exactly", () => {
    // $5.00 over 3 units: cumulative 167, 333, 500
    expect(refundAmountCents(three, 1)).toBe(167);
    expect(refundAmountCents({ ...three, refundedQty: 1 }, 1)).toBe(166);
    expect(refundAmountCents({ ...three, refundedQty: 2 }, 1)).toBe(167);
    expect(refundAmountCents(three, 3)).toBe(500);
    expect(refundAmountCents({ ...three, refundedQty: 1 }, 2)).toBe(333);
  });

  it("will not refund more than is left", () => {
    expect(() => refundAmountCents({ ...three, refundedQty: 2 }, 2)).toThrow(/Only 1 of 3/);
    expect(() => refundAmountCents(three, 0)).toThrow();
  });

  it("refunding 1 of 3 lines is a partial refund for that line's total", () => {
    const lines = [
      { saleLineId: "A", soldQty: 1, refundedQty: 0, lineTotalCents: 405 },
      { saleLineId: "B", soldQty: 1, refundedQty: 0, lineTotalCents: 495 },
      { saleLineId: "C", soldQty: 2, refundedQty: 0, lineTotalCents: 600 },
    ];
    const plan = planRefund(lines, [{ saleLineId: "B", qty: 1 }]);
    expect(plan).toEqual({
      lines: [{ saleLineId: "B", qty: 1, amountCents: 495 }],
      amountCents: 495,
      statusAfter: "partially_refunded",
    });
  });

  it("refunding everything left marks the sale refunded", () => {
    const lines = [
      { saleLineId: "A", soldQty: 2, refundedQty: 1, lineTotalCents: 400 },
      { saleLineId: "B", soldQty: 1, refundedQty: 0, lineTotalCents: 300 },
    ];
    const plan = planRefund(lines, [
      { saleLineId: "A", qty: 1 },
      { saleLineId: "B", qty: 1 },
    ]);
    expect(plan.amountCents).toBe(500);
    expect(plan.statusAfter).toBe("refunded");
  });

  it("rejects empty and unknown requests", () => {
    expect(() => planRefund([three], [])).toThrow(/at least one/);
    expect(() => planRefund([three], [{ saleLineId: "nope", qty: 1 }])).toThrow(/not on this sale/);
  });
});

describe("nextReceiptSeq", () => {
  it("moves past the highest number this device prefix has used", () => {
    expect(nextReceiptSeq("P", ["P-0001", "P-0042", "T-0100", "P-0007"], 1)).toBe(43);
  });

  it("never goes backwards", () => {
    expect(nextReceiptSeq("P", ["P-0003"], 10)).toBe(10);
  });

  it("ignores the other device and anything that is not prefix-dash-digits", () => {
    expect(nextReceiptSeq("P", ["T-0500", "PX-0009", "P-12a", "P-"], 5)).toBe(5);
  });

  it("handles numbers past four digits", () => {
    expect(nextReceiptSeq("T", ["T-12345"], 1)).toBe(12346);
  });
});
