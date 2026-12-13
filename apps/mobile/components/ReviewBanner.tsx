import type { ProductListItem } from "../lib/data/useProducts";
import { Banner } from "./ui/Banner";

/**
 * Shown on Sell and Stock until every seeded cost is confirmed (PLAN.md §5):
 * profit numbers are only as good as these costs.
 */
export function ReviewBanner({ products }: { readonly products: readonly ProductListItem[] }) {
  const toReview = products.filter((p) => p.needsReview).length;
  if (toReview === 0) return null;
  const unpriced = products.filter((p) => p.sellPriceUsdCents === null).length;
  return (
    <Banner
      tone="warning"
      title={`${toReview} ${toReview === 1 ? "product needs" : "products need"} checking`}
      message={
        `Costs came from a handwritten list. Profit figures stay rough until they're confirmed.` +
        (unpriced > 0
          ? ` ${unpriced} ${unpriced === 1 ? "has" : "have"} no sell price yet and can't be sold.`
          : "")
      }
    />
  );
}
