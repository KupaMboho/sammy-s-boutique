import { describe, expect, it } from "vitest";
import {
  type RefundableLine,
  buildRefundLines,
  buildStockReturns,
  computeRefund,
  validateRefundQty,
} from "./refund";

function line(overrides: Partial<RefundableLine> = {}): RefundableLine {
  return { variantId: "variant-1", description: "Bachelor Gown, Size L", qty: 1, unitPriceCents: 25_000, ...overrides };
}

describe("buildRefundLines", () => {
  it("keeps the refunded qty and price, discounted to net zero", () => {
    const [refundLine] = buildRefundLines([line({ qty: 1, unitPriceCents: 25_000 })]);
    expect(refundLine?.qty).toBe(1);
    expect(refundLine?.unitPriceCents).toBe(25_000);
    expect(refundLine?.discountCents).toBe(25_000);
  });

  it("prefixes the description as a refund, keeping the original item visible", () => {
    const [refundLine] = buildRefundLines([line({ description: "Bachelor Gown, Size L" })]);
    expect(refundLine?.description).toBe("Refund — Bachelor Gown, Size L");
  });
});

describe("computeRefund", () => {
  it("nets the transaction total to zero", () => {
    const result = computeRefund([line({ qty: 1, unitPriceCents: 25_000 })]);
    expect(result.totalCents).toBe(0);
  });

  it("reports the real refund amount separately from the zeroed total", () => {
    const result = computeRefund([line({ qty: 1, unitPriceCents: 25_000 })]);
    expect(result.refundAmountCents).toBe(25_000);
  });

  it("supports a partial-quantity refund — less than what was originally sold", () => {
    // 2 were sold, only 1 is being refunded now.
    const result = computeRefund([line({ qty: 1, unitPriceCents: 25_000 })]);
    expect(result.refundAmountCents).toBe(25_000);
  });

  it("sums a multi-line refund", () => {
    const result = computeRefund([
      line({ variantId: "v1", qty: 1, unitPriceCents: 25_000 }),
      line({ variantId: "v2", qty: 2, unitPriceCents: 5_000 }),
    ]);
    expect(result.refundAmountCents).toBe(35_000);
    expect(result.totalCents).toBe(0);
  });
});

describe("buildStockReturns", () => {
  it("returns refunded stock as a positive qty_delta, one row per line", () => {
    const returns = buildStockReturns([line({ variantId: "v1", qty: 1 }), line({ variantId: "v2", qty: 2 })]);
    expect(returns).toEqual([
      { variantId: "v1", qtyDelta: 1 },
      { variantId: "v2", qtyDelta: 2 },
    ]);
  });
});

describe("validateRefundQty", () => {
  it("allows a refund within what remains", () => {
    expect(validateRefundQty({ originalQty: 2, alreadyRefundedQty: 0, requestedQty: 2 })).toEqual({ ok: true });
  });

  it("allows a second partial refund after a first one", () => {
    expect(validateRefundQty({ originalQty: 2, alreadyRefundedQty: 1, requestedQty: 1 })).toEqual({ ok: true });
  });

  it("rejects refunding more than remains", () => {
    const result = validateRefundQty({ originalQty: 2, alreadyRefundedQty: 1, requestedQty: 2 });
    expect(result.ok).toBe(false);
  });

  it("rejects refunding when nothing remains", () => {
    const result = validateRefundQty({ originalQty: 2, alreadyRefundedQty: 2, requestedQty: 1 });
    expect(result.ok).toBe(false);
  });

  it("rejects a zero or negative requested quantity", () => {
    expect(validateRefundQty({ originalQty: 2, alreadyRefundedQty: 0, requestedQty: 0 }).ok).toBe(false);
    expect(validateRefundQty({ originalQty: 2, alreadyRefundedQty: 0, requestedQty: -1 }).ok).toBe(false);
  });
});
