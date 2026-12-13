/* eslint-disable @typescript-eslint/no-explicit-any */
import { describe, expect, it } from "vitest";
import { Text } from "react-native";
import { CartProvider, useCart, type CartDelivery } from "../lib/cart/CartContext";
import { act, render } from "./render";

const DELIVERY: CartDelivery = { feeCents: 11_000, provider: "courier_guy", destinationAddress: "12 Main Street" };

let cart: ReturnType<typeof useCart>;

function Harness() {
  cart = useCart();
  return (
    <Text>
      {cart.delivery === null ? "no-delivery" : `delivery-${cart.delivery.feeCents}`}·
      {`lines-${cart.lines.length}`}
    </Text>
  );
}

function mount() {
  return render(
    <CartProvider>
      <Harness />
    </CartProvider>,
  );
}

/** What checkout does: a fee line for the money, the record for the courier. */
function addDelivery(): void {
  act(() => {
    cart.addLine({
      variantId: null,
      description: "Delivery — 12 Main Street",
      qty: 1,
      unitPriceCents: 11_000,
      kind: "fee",
      feeKind: "delivery",
    } as any);
    cart.setDelivery(DELIVERY);
  });
}

describe("a delivery record and the fee line it describes cannot disagree", () => {
  it("keeps the record while its line is in the cart", () => {
    const view = mount();
    addDelivery();
    expect(view.hasText("delivery-11000")).toBe(true);
  });

  it("drops the record when its line is removed from the cart", () => {
    // The inverse of the reported bug: a delivery the shop believes it owes,
    // with nothing charged for it.
    const view = mount();
    addDelivery();
    const line = cart.lines.find((l) => l.kind === "fee" && l.feeKind === "delivery");
    act(() => cart.removeLine(line!.key));
    expect(view.hasText("no-delivery")).toBe(true);
  });

  it("drops the record when the cart is cleared", () => {
    const view = mount();
    addDelivery();
    act(() => cart.clear());
    expect(view.hasText("no-delivery")).toBe(true);
  });

  it("drops the record when the lines are replaced wholesale", () => {
    // Repricing and resuming a parked sale both go through replaceLines.
    const view = mount();
    addDelivery();
    act(() => cart.replaceLines([]));
    expect(view.hasText("no-delivery")).toBe(true);
  });

  it("reports nothing for an empty cart", () => {
    const view = mount();
    expect(view.hasText("no-delivery")).toBe(true);
  });
});
