import type { ProductForm } from "@sammys/core";
import type { Category, PriceRule, Product } from "./rows";
import { type WebMutation, type WriteContext, insertOf, updateOf } from "./write";

/**
 * The website's version of the app's saveProduct (apps/mobile/lib/products/saveProduct.ts):
 * the same columns, the same multi-buy rule handling. A removed rule is switched
 * off, never deleted, so old sale lines still point at it.
 */
export function productChanges(
  ctx: WriteContext,
  existing: Product | null,
  oldRule: PriceRule | null,
  categories: readonly Category[],
  form: ProductForm,
): WebMutation[] {
  const category = categories.find((c) => c.key === form.category && c.deleted_at === null);
  const fields = {
    category_id: category?.id ?? null,
    name: form.name,
    variant: form.variant,
    sell_price_usd_cents: form.sellPrice,
    list_cost_zar_cents: form.listCostZar,
    pack_size: form.packSize ?? 1,
    reorder_level: form.reorderLevel,
    needs_review: form.needsReview ? 1 : 0,
  };
  const out: WebMutation[] = [];
  const productId = existing?.id ?? ctx.newId();
  if (existing) {
    out.push(
      updateOf(ctx, "products", productId, {
        ...fields,
        review_note: form.needsReview ? existing.review_note : null,
      }),
    );
  } else {
    out.push(
      insertOf(ctx, "products", {
        id: productId,
        ...fields,
        // The cache column stays empty: each device works out its own (ADR-011).
        avg_cost_usd_cents: null,
        brand_code: null,
        photo_path: null,
        barcode: null,
        is_active: 1,
        review_note: null,
      }),
    );
  }

  const wantsRule = form.multiBuyQty !== null && form.multiBuyPrice !== null;
  const sameRule =
    oldRule !== null &&
    wantsRule &&
    oldRule.buy_qty === form.multiBuyQty &&
    oldRule.bundle_price_usd_cents === form.multiBuyPrice;
  if (sameRule) return out;
  if (oldRule) out.push(updateOf(ctx, "price_rules", oldRule.id, { is_active: 0 }));
  if (wantsRule) {
    out.push(
      insertOf(ctx, "price_rules", {
        product_id: productId,
        buy_qty: form.multiBuyQty,
        bundle_price_usd_cents: form.multiBuyPrice,
        is_active: 1,
      }),
    );
  }
  return out;
}

/** The active multi-buy rule of a product, if any. */
export function activeRule(rules: readonly PriceRule[], productId: string): PriceRule | null {
  return (
    rules.find((r) => r.product_id === productId && r.is_active === 1 && r.deleted_at === null) ?? null
  );
}
