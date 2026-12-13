import { type ReactNode, createContext, useCallback, useContext, useMemo, useState } from "react";
import {
  type CartLineInput,
  type CartTotals,
  type DiscountInput,
  allocateDiscountAcrossLines,
  computeCartTotals,
} from "@sammys/core";

export interface CartLineState extends CartLineInput {
  readonly key: string;
}

export interface AppliedDiscount {
  readonly input: DiscountInput;
  readonly amountCents: number;
  /** Who authorised it, when it needed authorising. */
  readonly approvedByStaffId: string | null;
  readonly reason: string | null;
}

/** What a delivery needs beyond the money: where it goes and who takes it. */
export interface CartDelivery {
  readonly feeCents: number;
  readonly provider: string;
  readonly destinationAddress: string | null;
}

interface CartState {
  readonly lines: readonly CartLineState[];
  readonly totals: CartTotals;
  readonly discount: AppliedDiscount | null;
  /**
   * Courier and address for a purchase being sent.
   *
   * On the cart rather than on the checkout screen, and cleared by clear(),
   * because the fee line it describes lives here. Kept on the screen, closing
   * checkout dropped the courier and address while leaving the fee in the cart
   * — the sale then charged for a delivery the shop had no way to send.
   */
  readonly delivery: CartDelivery | null;
  /** Cart value before any discount — what a discount is calculated against. */
  readonly grossSubtotalCents: number;
  setDiscount: (discount: AppliedDiscount | null) => void;
  setDelivery: (delivery: CartDelivery | null) => void;
  addLine: (line: Omit<CartLineInput, "discountCents" | "taxRateBp">) => void;
  incrementLine: (key: string, delta: number) => void;
  removeLine: (key: string) => void;
  clear: () => void;
  replaceLines: (lines: readonly CartLineState[]) => void;
}

const CartContext = createContext<CartState | null>(null);

/**
 * A line defaults to a plain sale line unless the caller sets `kind: "hire"`
 * (packages/core's CartLineInput). VAT is off store-wide until B2 changes
 * (taxRateBp: 0), not computed per line yet since there's no per-store rate
 * wired through from local settings.
 */
export function CartProvider({ children }: { children: ReactNode }) {
  const [lines, setLines] = useState<readonly CartLineState[]>([]);
  const [discount, setDiscountState] = useState<AppliedDiscount | null>(null);
  const [delivery, setDeliveryState] = useState<CartDelivery | null>(null);

  const addLine = useCallback((input: Omit<CartLineInput, "discountCents" | "taxRateBp">) => {
    setLines((prev) => {
      // Keyed on variantId + kind, not variantId alone — the same variant can be
      // in the cart once as a sale line and once as a hire line; those must stay
      // two separate rows, not merge into one with an ambiguous kind.
      // A fee never merges. Two fee lines both have a null variant, so the
      // match below would fold "Alterations R50" and "Courier R120" into one
      // line of two at R50 — the same key colliding on the absence of a key.
      // Each charge is its own reason, its own amount and its own approval.
      const existing =
        input.variantId === null
          ? undefined
          : prev.find(
              (line) =>
                line.variantId === input.variantId && (line.kind ?? "sale") === (input.kind ?? "sale"),
            );
      if (existing) {
        return prev.map((line) =>
          line.key === existing.key ? { ...line, qty: line.qty + input.qty } : line,
        );
      }
      return [
        ...prev,
        {
          ...input,
          key: `${input.variantId ?? "fee"}-${Date.now()}-${prev.length}`,
          discountCents: 0,
          taxRateBp: 0,
        },
      ];
    });
  }, []);

  const incrementLine = useCallback((key: string, delta: number) => {
    setLines((prev) =>
      prev
        .map((line) => (line.key === key ? { ...line, qty: line.qty + delta } : line))
        .filter((line) => line.qty > 0),
    );
  }, []);

  const removeLine = useCallback((key: string) => {
    setLines((prev) => prev.filter((line) => line.key !== key));
  }, []);

  const clear = useCallback(() => {
    setLines([]);
    setDiscountState(null);
    setDeliveryState(null);
  }, []);
  const replaceLines = useCallback((next: readonly CartLineState[]) => setLines(next), []);

  const grossSubtotalCents = useMemo(
    () => lines.reduce((sum, line) => sum + line.unitPriceCents * line.qty, 0),
    [lines],
  );

  /**
   * An order-level discount is spread across the lines before totalling, rather
   * than subtracted from the grand total afterwards. It has to be: the server
   * re-derives `subtotal/discount/tax` from `transaction_lines` and rejects the
   * transaction if they disagree (validate_transaction_totals), so the split
   * the client stores must be the split the lines actually carry.
   */
  const discountedLines = useMemo(() => {
    if (!discount || discount.amountCents <= 0) return lines;
    const gross = lines.map((line) => line.unitPriceCents * line.qty);
    const parts = allocateDiscountAcrossLines(Math.min(discount.amountCents, grossSubtotalCents), gross);
    return lines.map((line, index) => ({ ...line, discountCents: parts[index] ?? 0 }));
  }, [lines, discount, grossSubtotalCents]);

  const setDiscount = useCallback((next: AppliedDiscount | null) => setDiscountState(next), []);
  const setDelivery = useCallback((next: CartDelivery | null) => setDeliveryState(next), []);

  /**
   * The record only exists while the line it describes does.
   *
   * Derived rather than kept in step by hand, because the line can leave by
   * several doors — removed from the cart, replaced by a reprice, swapped in by
   * resuming a parked sale — and each one would have to remember. Read this way
   * the two cannot disagree: no fee line, no delivery, whichever door it left
   * by.
   */
  const effectiveDelivery = useMemo(
    () => (lines.some((line) => line.kind === "fee" && line.feeKind === "delivery") ? delivery : null),
    [lines, delivery],
  );

  const totals = useMemo(() => computeCartTotals(discountedLines), [discountedLines]);

  return (
    <CartContext.Provider value={{
        lines: discountedLines,
        totals,
        discount,
        grossSubtotalCents,
        setDiscount,
        delivery: effectiveDelivery,
        setDelivery,
        addLine,
        incrementLine,
        removeLine,
        clear,
        replaceLines,
      }}>
      {children}
    </CartContext.Provider>
  );
}

export function useCart(): CartState {
  const ctx = useContext(CartContext);
  if (!ctx) throw new Error("useCart must be used within CartProvider");
  return ctx;
}
