import { useCallback, useEffect, useState } from "react";
import { getDb } from "../db";
import { useSyncStatus } from "../sync/SyncProvider";
import { priceVariant } from "@sammys/core";

export interface CategoryRow {
  id: string;
  name: string;
  sort_order: number;
}

export interface ProductRow {
  id: string;
  category_id: string | null;
  name: string;
  is_sellable: number;
  is_hireable: number;
  is_pinned: number;
  image_path: string | null;
}

export interface VariantRow {
  id: string;
  product_id: string;
  sku: string | null;
  size: string | null;
  type: string | null;
  academic_level: string | null;
  fabric: string | null;
  colour: string | null;
  hood_style: string | null;
  trim: string | null;
  sale_price_cents: number | null;
  hire_price_cents: number | null;
  deposit_cents: number | null;
  replacement_value_cents: number | null;
  reorder_point: number;
  image_path: string | null;
}

/**
 * Today in Africa/Johannesburg as YYYY-MM-DD.
 *
 * A price list turns over on a *business* date, so this must not use the
 * device clock's date: a tablet left on UTC would switch to tomorrow's prices
 * two hours early every evening. en-CA is used only because it formats as
 * YYYY-MM-DD, which is what the stored dates are.
 */
function sastDateOnly(): string {
  return new Date().toLocaleDateString("en-CA", { timeZone: "Africa/Johannesburg" });
}

interface PriceListRow {
  id: string;
  institution_id: string | null;
  effective_from: string;
  effective_to: string | null;
  is_active: number;
}

interface PriceListItemRow {
  price_list_id: string;
  variant_id: string;
  sale_price_cents: number | null;
  hire_price_cents: number | null;
  deposit_cents: number | null;
}

export interface StockLevelRow {
  variant_id: string;
  qty_on_hand: number;
  qty_on_hire: number;
  qty_reserved: number;
}

export interface Catalogue {
  readonly categories: readonly CategoryRow[];
  readonly products: readonly ProductRow[];
  readonly variants: readonly VariantRow[];
  readonly stockByVariant: ReadonlyMap<string, StockLevelRow>;
}

const EMPTY: Catalogue = { categories: [], products: [], variants: [], stockByVariant: new Map() };

/**
 * Reads the local mirror — never a network call, so the sell screen renders
 * instantly offline (CLAUDE.md rule 9). Empty on a device's first run before the
 * initial sync pull lands; that's a real, correct state, not a loading bug, so
 * callers get an explicit `loading` flag rather than having to guess from an
 * empty catalogue whether data exists yet or hasn't arrived.
 */
export function useCatalogue(): {
  catalogue: Catalogue;
  loading: boolean;
  error: string | null;
  reload: () => Promise<void>;
} {
  const [catalogue, setCatalogue] = useState<Catalogue>(EMPTY);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  /** Always resolves loading to false, even on failure — a getDb() throw here
   * used to leave the product grid blank forever with no way to recover short
   * of restarting the app. */
  const reload = useCallback(async () => {
    try {
      const db = await getDb();
      const [categories, products, variants, stockLevels, priceLists, priceListItems] = await Promise.all([
        db.getAllAsync<CategoryRow>(`select id, name, sort_order from categories where is_active = 1 order by sort_order, name`),
        db.getAllAsync<ProductRow>(
          `select id, category_id, name, is_sellable, is_hireable, is_pinned, image_path from products where is_active = 1 order by sort_order, name`,
        ),
        db.getAllAsync<VariantRow>(
          `select id, product_id, sku, size, type, academic_level, colour, fabric, hood_style, trim, sale_price_cents, hire_price_cents, deposit_cents, replacement_value_cents, reorder_point, image_path
           from product_variants where is_active = 1`,
        ),
        db.getAllAsync<StockLevelRow>(`select variant_id, qty_on_hand, qty_on_hire, qty_reserved from stock_levels`),
        db.getAllAsync<PriceListRow>(
          `select id, institution_id, effective_from, effective_to, is_active from price_lists`,
        ),
        db.getAllAsync<PriceListItemRow>(
          `select price_list_id, variant_id, sale_price_cents, hire_price_cents, deposit_cents from price_list_items`,
        ),
      ]);

      // Branch prices are resolved here, once, so every screen downstream —
      // grid, cart, checkout, receipt — reads one already-correct number.
      // Resolving at each point of display would mean every caller repeating
      // the rules, and the first to forget charges the wrong price (ADR-016).
      //
      // The tablet's rows are already scoped to its own branch by RLS, so there
      // is nothing to filter by store here. Institution pricing is deliberately
      // not applied: no customer is known when the grid is drawn, and a price
      // that changes once one is chosen belongs to checkout, not the catalogue.
      const today = sastDateOnly();
      const lists = priceLists.map((row) => ({
        id: row.id,
        institutionId: row.institution_id,
        effectiveFrom: row.effective_from,
        effectiveTo: row.effective_to,
        isActive: row.is_active === 1,
      }));
      const items = priceListItems.map((row) => ({
        priceListId: row.price_list_id,
        variantId: row.variant_id,
        salePriceCents: row.sale_price_cents,
        hirePriceCents: row.hire_price_cents,
        depositCents: row.deposit_cents,
      }));
      const priced = variants.map((variant) => {
        const resolved = priceVariant({
          base: {
            salePriceCents: variant.sale_price_cents,
            hirePriceCents: variant.hire_price_cents,
            depositCents: variant.deposit_cents,
          },
          lists,
          items,
          variantId: variant.id,
          institutionId: null,
          onDate: today,
        });
        return {
          ...variant,
          sale_price_cents: resolved.salePriceCents,
          hire_price_cents: resolved.hirePriceCents,
          deposit_cents: resolved.depositCents,
        };
      });

      setCatalogue({
        categories,
        products,
        variants: priced,
        stockByVariant: new Map(stockLevels.map((row) => [row.variant_id, row])),
      });
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not load the catalogue");
    } finally {
      setLoading(false);
    }
  }, []);

  // Re-reads after every sync cycle completes, so a catalogue pulled while the
  // cashier is mid-shift shows up without them having to back out of the screen.
  const { lastSyncedAt } = useSyncStatus();

  useEffect(() => {
    void reload();
  }, [reload, lastSyncedAt]);

  return { catalogue, loading, error, reload };
}
