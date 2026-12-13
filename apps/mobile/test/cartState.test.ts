import { describe, expect, it } from "vitest";
import {
  type CartState,
  EMPTY_CART,
  cartReducer,
  cartTotals,
  qtyInCart,
} from "../lib/cart/cartState";

const brush = {
  productId: "brush",
  name: "BG Acrylic Brush",
  unitPriceCents: 200,
  multiBuy: { id: "rule-brush", qty: 2, priceUsdCents: 300 },
};
const gel = { productId: "gel", name: "BG Shiny Top", unitPriceCents: 550, multiBuy: null };

const run = (...actions: Parameters<typeof cartReducer>[1][]): CartState =>
  actions.reduce(cartReducer, EMPTY_CART);

describe("cartReducer", () => {
  it("adds, and tapping again adds one more", () => {
    const cart = run(
      { type: "add", product: brush },
      { type: "add", product: gel },
      { type: "add", product: brush },
      { type: "add", product: brush },
    );
    expect(cart.items.map((i) => [i.productId, i.qty])).toEqual([
      ["brush", 3],
      ["gel", 1],
    ]);
    expect(qtyInCart(cart, "brush")).toBe(3);
    expect(qtyInCart(cart, "nope")).toBe(0);
    // 3 brushes = $5.00 with the multi-buy, + gel $5.50
    expect(cartTotals(cart).totalCents).toBe(1050);
  });

  it("stepping to zero removes the line; the cart discount goes with the last line", () => {
    const cart = run(
      { type: "add", product: gel },
      { type: "cartDiscount", discount: { kind: "amount", amountCents: 50 } },
      { type: "setQty", productId: "gel", qty: 0 },
    );
    expect(cart.items).toEqual([]);
    expect(cart.cartDiscount).toBe(null);
  });

  it("ignores nonsense quantities and caps at 999", () => {
    const cart = run({ type: "add", product: gel }, { type: "setQty", productId: "gel", qty: 1.5 });
    expect(cart.items[0]?.qty).toBe(1);
    expect(
      run({ type: "add", product: gel }, { type: "setQty", productId: "gel", qty: 5000 }).items[0]
        ?.qty,
    ).toBe(999);
  });

  it("applies line and cart discounts through core", () => {
    const cart = run(
      { type: "add", product: brush },
      { type: "add", product: brush },
      { type: "add", product: gel },
      {
        type: "lineDiscount",
        productId: "gel",
        discount: { kind: "percent", basisPoints: 1000 },
      },
      { type: "cartDiscount", discount: { kind: "amount", amountCents: 100 } },
    );
    const totals = cartTotals(cart);
    // brushes $3.00 (bundle) + gel $5.50 − 10% ($0.55) = $7.95; − $1.00 = $6.95
    expect(totals.subtotalCents).toBe(850);
    expect(totals.lineDiscountCents).toBe(55);
    expect(totals.totalCents).toBe(695);
  });

  it("keeps customer and location, and clears everything after a sale", () => {
    const customer = { id: "c1", name: "Tari", phone: null, businessName: null };
    const cart = run(
      { type: "add", product: gel },
      { type: "customer", customer },
      { type: "location", note: "Avondale" },
    );
    expect(cart.customer).toEqual(customer);
    expect(cart.locationNote).toBe("Avondale");
    expect(cartReducer(cart, { type: "clear" })).toEqual(EMPTY_CART);
  });
});
