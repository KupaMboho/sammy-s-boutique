import { useCallback, useEffect, useState } from "react";
import type { QtyTier } from "@sammys/core";
import { loadQuantityBreaks } from "./institutionPricing";
import { useSyncStatus } from "../sync/SyncProvider";

export interface BreakHint {
  /** The break now in force, if the line already qualifies. */
  readonly active: { readonly minQty: number; readonly unitPriceCents: number } | null;
  /** The next one up, so a cashier can tell the customer what one more would do. */
  readonly next: { readonly minQty: number; readonly unitPriceCents: number; readonly moreNeeded: number } | null;
}

/**
 * Quantity breaks for the cart, so a bulk order is never discounted silently.
 *
 * Reads the same price list the till will actually charge from, so a hint
 * cannot promise a figure checkout does not honour.
 *
 * The cart is priced before anyone knows who is buying, so this loads the
 * walk-in resolution — a global list's breaks, which is how the pre-school
 * gowns are priced. An institution's own breaks are applied at checkout when
 * the customer is chosen, and reported there.
 */
export function useQuantityBreaks(): (variantId: string, qty: number, unitPriceCents: number) => BreakHint | null {
  const [breaks, setBreaks] = useState<ReadonlyMap<string, readonly QtyTier[]>>(new Map());
  const { lastSyncedAt } = useSyncStatus();

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const today = new Date().toLocaleDateString("en-CA", { timeZone: "Africa/Johannesburg" });
        const loaded = await loadQuantityBreaks(null, today);
        if (!cancelled) setBreaks(loaded);
      } catch {
        // No hint is a fair degraded state; a broken cart is not.
        if (!cancelled) setBreaks(new Map());
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [lastSyncedAt]);

  return useCallback(
    (variantId: string, qty: number, unitPriceCents: number): BreakHint | null => {
      const tiers = breaks.get(variantId);
      if (tiers === undefined || tiers.length === 0) return null;

      // A tier with no price of its own sets nothing, so it is not a hint.
      const priced = tiers.filter(
        (tier): tier is { minQty: number; salePriceCents: number } => tier.salePriceCents !== null,
      );
      if (priced.length === 0) return null;

      const reached = priced.filter((tier) => tier.minQty <= qty);
      const upcoming = priced.filter((tier) => tier.minQty > qty);

      const activeTier = reached.length > 0 ? reached[reached.length - 1]! : null;
      const nextTier = upcoming.length > 0 ? upcoming[0]! : null;

      // Only worth saying when it actually beats what the line is paying now.
      const active =
        activeTier !== null && activeTier.salePriceCents < unitPriceCents
          ? { minQty: activeTier.minQty, unitPriceCents: activeTier.salePriceCents }
          : null;
      const next =
        nextTier !== null && nextTier.salePriceCents < unitPriceCents
          ? {
              minQty: nextTier.minQty,
              unitPriceCents: nextTier.salePriceCents,
              moreNeeded: nextTier.minQty - qty,
            }
          : null;

      if (active === null && next === null) return null;
      return { active, next };
    },
    [breaks],
  );
}
