import { describe, expect, it } from "vitest";
import { type CartLineInput, computeCart } from "./cart";
import { allocateProportionally, parsePercent, resolveDiscountCents } from "./discount";
import { isValidMultiBuy, priceWithMultiBuy } from "./pricing";

const BRUSH_RULE = { id: "rule-brush", qty: 2, priceUsdCents: 300 }; // 2 for $3.00

describe("priceWithMultiBuy (Acrylic Brush: $2.00, 2 for $3.00)", () => {
  it.each([
    // qty, gross, saving: worked by hand
    [1, 200, 0], // below the deal
    [2, 400, 100], // one bundle: $3.00
    [3, 600, 100], // bundle + single: $5.00
    [4, 800, 200], // two bundles: $6.00
    [5, 1000, 200], // two bundles + single: $8.00
  ])("%i brushes: gross %i, saving %i", (qty, gross, saving) => {
    const result = priceWithMultiBuy(qty, 200, BRUSH_RULE);
    expect(result.grossCents).toBe(gross);
    expect(result.multibuyDiscountCents).toBe(saving);
  });

  it("ignores a rule that is no cheaper than singles", () => {
    expect(priceWithMultiBuy(2, 200, { qty: 2, priceUsdCents: 400 }).multibuyDiscountCents).toBe(0);
    expect(priceWithMultiBuy(2, 200, { qty: 2, priceUsdCents: 500 }).multibuyDiscountCents).toBe(0);
  });

  it("works with no rule and rejects bad quantities", () => {
    expect(priceWithMultiBuy(3, 250, null)).toEqual({
      grossCents: 750,
      multibuyDiscountCents: 0,
      bundles: 0,
    });
    expect(() => priceWithMultiBuy(0, 200, null)).toThrow();
    expect(() => priceWithMultiBuy(1.5, 200, null)).toThrow();
  });

  it("validates rules for saving", () => {
    expect(isValidMultiBuy({ qty: 2, priceUsdCents: 300 }, 200)).toBe(true);
    expect(isValidMultiBuy({ qty: 2, priceUsdCents: 400 }, 200)).toBe(false);
    expect(isValidMultiBuy({ qty: 1, priceUsdCents: 100 }, 200)).toBe(false);
    expect(isValidMultiBuy({ qty: 2, priceUsdCents: 0 }, 200)).toBe(false);
    expect(isValidMultiBuy({ qty: 3, priceUsdCents: 500 }, null)).toBe(true);
  });
});

describe("discounts", () => {
  it("resolves amount and percent, clamped to the base", () => {
    expect(resolveDiscountCents(null, 1000)).toBe(0);
    expect(resolveDiscountCents({ kind: "amount", amountCents: 150 }, 1000)).toBe(150);
    expect(resolveDiscountCents({ kind: "amount", amountCents: 1500 }, 1000)).toBe(1000);
    expect(resolveDiscountCents({ kind: "percent", basisPoints: 1000 }, 999)).toBe(100); // 99.9 → 100
    expect(resolveDiscountCents({ kind: "percent", basisPoints: 1000 }, 994)).toBe(99); // 99.4 → 99
    expect(resolveDiscountCents({ kind: "percent", basisPoints: 10_000 }, 777)).toBe(777);
    expect(() => resolveDiscountCents({ kind: "percent", basisPoints: 10_001 }, 100)).toThrow();
  });

  it("allocates a cart discount by value, to the cent", () => {
    // $1.00 across $2.00, $3.00, $5.00 → 20, 30, 50
    expect(allocateProportionally(100, [200, 300, 500])).toEqual([20, 30, 50]);
    // $1.00 across three equal lines: 33.33 each → the extra cent to the first
    expect(allocateProportionally(100, [100, 100, 100])).toEqual([34, 33, 33]);
    // remainders: 10 × 7/9 = 7.78, 10 × 2/9 = 2.22 → 8, 2
    expect(allocateProportionally(10, [700, 200])).toEqual([8, 2]);
    expect(allocateProportionally(0, [100, 200])).toEqual([0, 0]);
    expect(allocateProportionally(50, [])).toEqual([]);
    expect(() => allocateProportionally(301, [100, 200])).toThrow();
  });

  it("always sums exactly and never exceeds a line", () => {
    for (let discount = 0; discount <= 600; discount += 7) {
      const lines = [1, 199, 400];
      const parts = allocateProportionally(discount, lines);
      expect(parts.reduce((a, b) => a + b, 0)).toBe(discount);
      parts.forEach((part, i) => expect(part).toBeLessThanOrEqual(lines[i]!));
    }
  });

  it("parses percentages", () => {
    expect(parsePercent("10")).toBe(1000);
    expect(parsePercent("12.5%")).toBe(1250);
    expect(parsePercent("12,5")).toBe(1250);
    expect(parsePercent("7,25%")).toBe(725);
    expect(parsePercent(" 100 ")).toBe(10_000);
    expect(parsePercent("100.01")).toBe(null);
    expect(parsePercent("-5")).toBe(null);
    expect(parsePercent("abc")).toBe(null);
  });
});

describe("computeCart", () => {
  const line = (
    key: string,
    qty: number,
    unit: number,
    extra: Partial<CartLineInput> = {},
  ): CartLineInput => ({
    key,
    qty,
    unitPriceCents: unit,
    multiBuy: null,
    lineDiscount: null,
    ...extra,
  });

  it("totals a plain three-item sale", () => {
    const cart = computeCart([line("a", 1, 500), line("b", 2, 250), line("c", 1, 1200)], null);
    expect(cart.itemCount).toBe(4);
    expect(cart.grossCents).toBe(2200);
    expect(cart.subtotalCents).toBe(2200);
    expect(cart.totalCents).toBe(2200);
    expect(cart.lines.map((l) => l.lineTotalCents)).toEqual([500, 500, 1200]);
  });

  it("applies multi-buy, a line discount and a cart discount in order", () => {
    // Brushes: 3 × $2.00 = $6.00, multi-buy −$1.00 → $5.00, line −10% → −$0.50 → $4.50
    // Gel: 1 × $5.50 → $5.50
    // Before cart discount: $10.00; cart discount $1.00 → split 45 / 55
    const cart = computeCart(
      [
        line("brush", 3, 200, {
          multiBuy: BRUSH_RULE,
          lineDiscount: { kind: "percent", basisPoints: 1000 },
        }),
        line("gel", 1, 550),
      ],
      { kind: "amount", amountCents: 100 },
    );
    expect(cart.grossCents).toBe(1150);
    expect(cart.multibuyDiscountCents).toBe(100);
    expect(cart.subtotalCents).toBe(1050);
    expect(cart.lineDiscountCents).toBe(50);
    expect(cart.cartDiscountCents).toBe(100);
    expect(cart.totalCents).toBe(900);

    const [brush, gel] = cart.lines;
    expect(brush).toMatchObject({
      grossCents: 600,
      multibuyDiscountCents: 100,
      lineDiscountCents: 50,
      displayCents: 450,
      cartDiscountCents: 45,
      lineTotalCents: 405,
    });
    expect(gel).toMatchObject({ displayCents: 550, cartDiscountCents: 55, lineTotalCents: 495 });
    // Line totals always reconcile to the sale total.
    expect(cart.lines.reduce((s, l) => s + l.lineTotalCents, 0)).toBe(cart.totalCents);
  });

  it("clamps a cart discount larger than the cart (a gift)", () => {
    const cart = computeCart([line("a", 1, 300)], { kind: "amount", amountCents: 1000 });
    expect(cart.cartDiscountCents).toBe(300);
    expect(cart.totalCents).toBe(0);
  });

  it("handles an empty cart", () => {
    const cart = computeCart([], { kind: "percent", basisPoints: 1000 });
    expect(cart.totalCents).toBe(0);
    expect(cart.lines).toEqual([]);
  });
});
