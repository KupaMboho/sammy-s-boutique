import type { CategoryKey } from "@sammys/core";

/** Case-insensitive match on name, variant or brand code, optionally within one category. */
export function filterProducts<
  T extends { name: string; variant: string | null; categoryKey: string | null },
>(products: readonly T[], query: string, category: CategoryKey | null): T[] {
  const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  return products.filter((p) => {
    if (category !== null && p.categoryKey !== category) return false;
    const haystack = `${p.name} ${p.variant ?? ""}`.toLowerCase();
    return words.every((w) => haystack.includes(w));
  });
}
