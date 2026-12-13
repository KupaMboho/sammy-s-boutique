import { type CategoryKey, type ProductForm, formatCents } from "@sammys/core";
import type { Db } from "../db/port";
import { type WriteContext, insertRow, shared, updateRow } from "../db/writeLocal";

export interface ProductRecord {
  readonly id: string;
  readonly name: string;
  readonly variant: string | null;
  readonly category: CategoryKey;
  readonly sellPriceUsdCents: number | null;
  readonly listCostZarCents: number | null;
  readonly packSize: number;
  readonly reorderLevel: number | null;
  readonly needsReview: boolean;
  readonly reviewNote: string | null;
  readonly isActive: boolean;
  readonly rule: {
    readonly id: string;
    readonly qty: number;
    readonly priceUsdCents: number;
  } | null;
}

export async function loadProduct(db: Db, id: string): Promise<ProductRecord | null> {
  const row = await db.first<{
    id: string;
    name: string;
    variant: string | null;
    category_key: CategoryKey | null;
    sell_price_usd_cents: number | null;
    list_cost_zar_cents: number | null;
    pack_size: number;
    reorder_level: number | null;
    needs_review: number;
    review_note: string | null;
    is_active: number;
    rule_id: string | null;
    buy_qty: number | null;
    bundle_price_usd_cents: number | null;
  }>(
    `select p.id, p.name, p.variant, c.key as category_key, p.sell_price_usd_cents,
            p.list_cost_zar_cents, p.pack_size, p.reorder_level, p.needs_review, p.review_note,
            p.is_active, r.id as rule_id, r.buy_qty, r.bundle_price_usd_cents
     from products p
     left join categories c on c.id = p.category_id
     left join price_rules r on r.product_id = p.id and r.is_active = 1 and r.deleted_at is null
     where p.id = $id and p.deleted_at is null`,
    { $id: id },
  );
  if (!row) return null;
  return {
    id: row.id,
    name: row.name,
    variant: row.variant,
    category: row.category_key ?? "other",
    sellPriceUsdCents: row.sell_price_usd_cents,
    listCostZarCents: row.list_cost_zar_cents,
    packSize: row.pack_size,
    reorderLevel: row.reorder_level,
    needsReview: row.needs_review === 1,
    reviewNote: row.review_note,
    isActive: row.is_active === 1,
    rule:
      row.rule_id && row.buy_qty !== null && row.bundle_price_usd_cents !== null
        ? { id: row.rule_id, qty: row.buy_qty, priceUsdCents: row.bundle_price_usd_cents }
        : null,
  };
}

/** The strings the edit form starts from. */
export function toFormInput(p: ProductRecord | null) {
  const money = (c: number | null) => (c === null ? "" : formatCents(c));
  return {
    name: p?.name ?? "",
    variant: p?.variant ?? "",
    category: p?.category ?? ("other" as CategoryKey),
    sellPrice: money(p?.sellPriceUsdCents ?? null),
    multiBuyQty: p?.rule ? String(p.rule.qty) : "",
    multiBuyPrice: money(p?.rule?.priceUsdCents ?? null),
    listCostZar: money(p?.listCostZarCents ?? null),
    packSize: p ? String(p.packSize) : "1",
    reorderLevel: p?.reorderLevel != null ? String(p.reorderLevel) : "",
    needsReview: p?.needsReview ?? false,
  };
}

/**
 * Creates or updates a product and its multi-buy rule. Changing a price never
 * touches past sales: their lines carry their own snapshot (rule 3). A rule that
 * is removed is switched off, not deleted, so old sale lines still point at it.
 */
export async function saveProduct(
  db: Db,
  ctx: WriteContext,
  id: string | null,
  form: ProductForm,
): Promise<string> {
  const productId = id ?? ctx.newId();
  await db.transaction(async () => {
    const category = await db.first<{ id: string }>(
      "select id from categories where key = $key and deleted_at is null limit 1",
      { $key: form.category },
    );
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

    const existing = id ? await loadProduct(db, id) : null;
    if (existing) {
      await updateRow(db, ctx, "products", productId, {
        ...fields,
        // Once she has checked it, the import note no longer applies.
        review_note: form.needsReview ? existing.reviewNote : null,
      });
    } else {
      await insertRow(db, ctx, "products", {
        id: productId,
        ...shared(ctx),
        ...fields,
        avg_cost_usd_cents: null,
        photo_path: null,
        barcode: null,
        is_active: 1,
        review_note: null,
      });
    }

    const oldRule = existing?.rule ?? null;
    const wantsRule = form.multiBuyQty !== null && form.multiBuyPrice !== null;
    const sameRule =
      oldRule !== null &&
      wantsRule &&
      oldRule.qty === form.multiBuyQty &&
      oldRule.priceUsdCents === form.multiBuyPrice;
    if (sameRule) return;
    if (oldRule) await updateRow(db, ctx, "price_rules", oldRule.id, { is_active: 0 });
    if (wantsRule) {
      await insertRow(db, ctx, "price_rules", {
        id: ctx.newId(),
        ...shared(ctx),
        product_id: productId,
        buy_qty: form.multiBuyQty,
        bundle_price_usd_cents: form.multiBuyPrice,
        is_active: 1,
      });
    }
  });
  return productId;
}

export async function setProductActive(
  db: Db,
  ctx: WriteContext,
  id: string,
  active: boolean,
): Promise<void> {
  await db.transaction(() => updateRow(db, ctx, "products", id, { is_active: active ? 1 : 0 }));
}
