import {
  CATEGORY_KEYS,
  CATEGORY_LABELS,
  DEFAULT_ZAR_PER_USD_E4,
  type SeedProduct,
} from "@sammys/core";
import type { SyncTable } from "@sammys/sync";

/**
 * Turns the parsed seed catalogue into the rows a first run inserts. Pure: ids,
 * clock and device come in through `ctx`, so it is tested without a device.
 *
 * Every id is deterministic (ctx.seedId), so the phone and the tablet produce the
 * same rows and sync merges them (ADR-006).
 */

export interface SeedContext {
  readonly now: string;
  readonly deviceId: string;
  readonly seedId: (kind: string, naturalKey: string) => string;
}

export interface PlannedRow {
  readonly table: SyncTable;
  readonly row: Readonly<Record<string, string | number | null>>;
}

export const DEFAULT_BUSINESS_NAME = "Sammy's Boutique";
export const DEFAULT_TAGLINE = "Nail supplies, delivered.";

export function planSeedImport(products: readonly SeedProduct[], ctx: SeedContext): PlannedRow[] {
  const shared = {
    created_at: ctx.now,
    updated_at: ctx.now,
    deleted_at: null,
    device_id: ctx.deviceId,
  };
  const rows: PlannedRow[] = [];

  rows.push({
    table: "settings",
    row: {
      id: ctx.seedId("settings", "singleton"),
      ...shared,
      business_name: DEFAULT_BUSINESS_NAME,
      tagline: DEFAULT_TAGLINE,
      receipt_footer: "Thank you for shopping with Sammy's Boutique!",
      phone: null,
      default_zar_per_usd_e4: DEFAULT_ZAR_PER_USD_E4,
      low_stock_default: 3,
    },
  });

  const categoryId = new Map<string, string>();
  CATEGORY_KEYS.forEach((key, index) => {
    const id = ctx.seedId("category", key);
    categoryId.set(key, id);
    rows.push({
      table: "categories",
      row: { id, ...shared, key, name: CATEGORY_LABELS[key], sort_order: index },
    });
  });

  for (const product of products) {
    const id = ctx.seedId("product", product.name);
    rows.push({
      table: "products",
      row: {
        id,
        ...shared,
        category_id: categoryId.get(product.category) ?? null,
        name: product.name,
        brand_code: product.brandCode,
        variant: product.variant,
        sell_price_usd_cents: product.sellPriceUsdCents,
        list_cost_zar_cents: product.listCostZarCents,
        // A cache derived from stock movements; there are none yet.
        avg_cost_usd_cents: null,
        pack_size: product.packSize ?? 1,
        reorder_level: null,
        photo_path: null,
        barcode: null,
        is_active: 1,
        needs_review: product.needsReview ? 1 : 0,
        review_note: product.reviewNote,
      },
    });

    if (product.multiBuy !== null) {
      rows.push({
        table: "price_rules",
        row: {
          id: ctx.seedId("price_rule", `${product.name}#${product.multiBuy.qty}`),
          ...shared,
          product_id: id,
          buy_qty: product.multiBuy.qty,
          bundle_price_usd_cents: product.multiBuy.priceUsdCents,
          is_active: 1,
        },
      });
    }
  }

  return rows;
}
