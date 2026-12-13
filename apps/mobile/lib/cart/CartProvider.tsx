import type { CartTotals } from "@sammys/core";
import {
  type Dispatch,
  type ReactNode,
  createContext,
  useContext,
  useMemo,
  useReducer,
} from "react";
import { type CartAction, type CartState, EMPTY_CART, cartReducer, cartTotals } from "./cartState";

interface CartContextValue {
  readonly cart: CartState;
  readonly totals: CartTotals;
  readonly dispatch: Dispatch<CartAction>;
}

const CartContext = createContext<CartContextValue | null>(null);

/**
 * In memory only: a half-built cart survives the app lock (the lock is an
 * overlay) but not a restart, which is the right trade for a cart that lives
 * for a minute.
 */
export function CartProvider({ children }: { readonly children: ReactNode }) {
  const [cart, dispatch] = useReducer(cartReducer, EMPTY_CART);
  const value = useMemo(() => ({ cart, totals: cartTotals(cart), dispatch }), [cart]);
  return <CartContext.Provider value={value}>{children}</CartContext.Provider>;
}

export function useCart(): CartContextValue {
  const value = useContext(CartContext);
  if (!value) throw new Error("useCart must be used inside CartProvider");
  return value;
}
