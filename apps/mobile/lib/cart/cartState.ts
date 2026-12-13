import { type CartTotals, type DiscountInput, type MultiBuyRule, computeCart } from "@sammys/core";
import type { Customer } from "../customers/customers";

/**
 * The cart being built on the Sell screen. Pure reducer, tested in
 * test/cartState.test.ts; the totals always come from core's computeCart.
 */

export interface CartItem {
  readonly productId: string;
  readonly name: string;
  readonly unitPriceCents: number;
  readonly multiBuy: MultiBuyRule | null;
  readonly qty: number;
  readonly lineDiscount: DiscountInput | null;
}

export interface CartState {
  readonly items: readonly CartItem[];
  readonly cartDiscount: DiscountInput | null;
  readonly customer: Customer | null;
  readonly locationNote: string;
}

export const EMPTY_CART: CartState = {
  items: [],
  cartDiscount: null,
  customer: null,
  locationNote: "",
};

export type CartAction =
  | {
      readonly type: "add";
      readonly product: Omit<CartItem, "qty" | "lineDiscount">;
    }
  | { readonly type: "setQty"; readonly productId: string; readonly qty: number }
  | { readonly type: "remove"; readonly productId: string }
  | {
      readonly type: "lineDiscount";
      readonly productId: string;
      readonly discount: DiscountInput | null;
    }
  | { readonly type: "cartDiscount"; readonly discount: DiscountInput | null }
  | { readonly type: "customer"; readonly customer: Customer | null }
  | { readonly type: "location"; readonly note: string }
  | { readonly type: "clear" };

export function cartReducer(state: CartState, action: CartAction): CartState {
  switch (action.type) {
    case "add": {
      const existing = state.items.find((i) => i.productId === action.product.productId);
      if (existing) {
        return cartReducer(state, {
          type: "setQty",
          productId: existing.productId,
          qty: existing.qty + 1,
        });
      }
      return {
        ...state,
        items: [...state.items, { ...action.product, qty: 1, lineDiscount: null }],
      };
    }
    case "setQty": {
      if (!Number.isInteger(action.qty)) return state;
      if (action.qty <= 0)
        return cartReducer(state, { type: "remove", productId: action.productId });
      return {
        ...state,
        items: state.items.map((i) =>
          i.productId === action.productId ? { ...i, qty: Math.min(action.qty, 999) } : i,
        ),
      };
    }
    case "remove": {
      const items = state.items.filter((i) => i.productId !== action.productId);
      // An empty cart has nothing to discount.
      return { ...state, items, cartDiscount: items.length ? state.cartDiscount : null };
    }
    case "lineDiscount":
      return {
        ...state,
        items: state.items.map((i) =>
          i.productId === action.productId ? { ...i, lineDiscount: action.discount } : i,
        ),
      };
    case "cartDiscount":
      return { ...state, cartDiscount: action.discount };
    case "customer":
      return { ...state, customer: action.customer };
    case "location":
      return { ...state, locationNote: action.note };
    case "clear":
      return EMPTY_CART;
  }
}

export function cartTotals(state: CartState): CartTotals {
  return computeCart(
    state.items.map((i) => ({
      key: i.productId,
      qty: i.qty,
      unitPriceCents: i.unitPriceCents,
      multiBuy: i.multiBuy,
      lineDiscount: i.lineDiscount,
    })),
    state.cartDiscount,
  );
}

export function qtyInCart(state: CartState, productId: string): number {
  return state.items.find((i) => i.productId === productId)?.qty ?? 0;
}
