import { useFocusEffect } from "expo-router";
import { useCallback, useEffect, useRef, useState } from "react";
import { lowStockLevel } from "@sammys/core";
import { useApp } from "../AppProvider";
import { useSync } from "../sync/SyncProvider";
import { onHandSql, reservedSql } from "../stock/sql";

/** Matches the `settings.low_stock_default` column default, for a shop with no settings row yet. */
const DEFAULT_LOW_STOCK = 3;

export interface ProductListItem {
  readonly id: string;
  readonly name: string;
  readonly variant: string | null;
  readonly categoryKey: string | null;
  readonly categoryName: string | null;
  readonly sellPriceUsdCents: number | null;
  readonly listCostZarCents: number | null;
  readonly packSize: number;
  readonly needsReview: boolean;
  readonly reviewNote: string | null;
  readonly isActive: boolean;
  /** Sum of stock_movements (rule 3). Never a stored column. */
  readonly onHand: number;
  /** Units set aside on open lay-bys (ADR-016). Available = onHand − reserved. */
  readonly reserved: number;
  readonly multiBuy: {
    readonly id: string;
    readonly qty: number;
    readonly priceUsdCents: number;
  } | null;
  /** Cached weighted average cost (USD cents), or null before any costed stock. */
  readonly avgCostUsdCents: number | null;
  readonly reorderLevel: number | null;
  /** The product's reorder level, or the shop default when it has none. */
  readonly lowLevel: number;
  /** The product picture (ADR-021), or null for the initial tile. */
  readonly imageId: string | null;
}

interface Row {
  id: string;
  name: string;
  variant: string | null;
  category_key: string | null;
  category_name: string | null;
  sell_price_usd_cents: number | null;
  list_cost_zar_cents: number | null;
  pack_size: number;
  needs_review: number;
  review_note: string | null;
  is_active: number;
  on_hand: number;
  reserved: number;
  rule_id: string | null;
  buy_qty: number | null;
  avg_cost_usd_cents: number | null;
  reorder_level: number | null;
  bundle_price_usd_cents: number | null;
  low_default: number | null;
  image_id: string | null;
}

const QUERY = `
  select p.id, p.name, p.variant, c.key as category_key, c.name as category_name,
         p.sell_price_usd_cents, p.list_cost_zar_cents, p.pack_size, p.needs_review, p.review_note, p.is_active,
         ${onHandSql("p.id")} as on_hand, ${reservedSql("p.id")} as reserved,
         r.id as rule_id, r.buy_qty, r.bundle_price_usd_cents, p.avg_cost_usd_cents, p.reorder_level, p.image_id,
         (select low_stock_default from settings where deleted_at is null limit 1) as low_default
  from products p
  left join categories c on c.id = p.category_id
  left join price_rules r on r.product_id = p.id and r.is_active = 1 and r.deleted_at is null
  where p.deleted_at is null
  order by coalesce(c.sort_order, 999), p.name collate nocase`;

/**
 * Products with derived stock, reloaded whenever the screen gains focus and when a
 * sync brings in the other device's sales or stock, so the Sell and Stock screens
 * show the shared stock without leaving the screen.
 */
export function useProducts() {
  const { db } = useApp();
  const { dataVersion } = useSync();
  const [products, setProducts] = useState<readonly ProductListItem[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const rows = await db.getAllAsync<Row>(QUERY);
      setProducts(
        rows.map((r) => ({
          id: r.id,
          name: r.name,
          variant: r.variant,
          categoryKey: r.category_key,
          categoryName: r.category_name,
          sellPriceUsdCents: r.sell_price_usd_cents,
          listCostZarCents: r.list_cost_zar_cents,
          packSize: r.pack_size,
          needsReview: r.needs_review === 1,
          reviewNote: r.review_note,
          isActive: r.is_active === 1,
          onHand: r.on_hand,
          reserved: r.reserved,
          multiBuy:
            r.rule_id !== null && r.buy_qty !== null && r.bundle_price_usd_cents !== null
              ? { id: r.rule_id, qty: r.buy_qty, priceUsdCents: r.bundle_price_usd_cents }
              : null,
          avgCostUsdCents: r.avg_cost_usd_cents,
          reorderLevel: r.reorder_level,
          lowLevel: lowStockLevel(r.reorder_level, r.low_default ?? DEFAULT_LOW_STOCK),
          imageId: r.image_id,
        })),
      );
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }, [db]);

  useFocusEffect(
    useCallback(() => {
      load();
    }, [load]),
  );

  const seenVersion = useRef(dataVersion);
  useEffect(() => {
    if (seenVersion.current === dataVersion) return;
    seenVersion.current = dataVersion;
    load();
  }, [dataVersion, load]);

  return { products, error, reload: load };
}
