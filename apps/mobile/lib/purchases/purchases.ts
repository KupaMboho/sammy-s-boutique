import { type PurchaseLineInput, PurchaseError, cleanReason, planPurchase } from "@sammys/core";
import type { Db } from "../db/port";
import { type WriteContext, insertRow, shared, updateRow } from "../db/writeLocal";
import { refreshAverageCache } from "../stock/costs";

export interface ReceiveInput {
  readonly supplierId: string | null;
  /** The invoice date, YYYY-MM-DD. */
  readonly purchasedOn: string;
  readonly zarPerUsdE4: number;
  readonly extraCostsZarCents: number;
  readonly note: string | null;
  readonly lines: readonly PurchaseLineInput[];
}

/**
 * Receives a purchase in one transaction: the purchase, its lines (with the
 * rate, allocated extras and landed USD cost), a `purchase` movement per line
 * carrying that landed cost, and the new weighted average (ADR-011).
 *
 * The movements are dated now, when the stock entered the ledger, not the
 * invoice date: back-dating would reorder them against sales already made and
 * change averages those sales did not see.
 *
 * The invoiced unit cost and pack size become the product's latest supplier
 * list cost and pack size, so the restock estimate uses today's prices.
 */
export async function receiveStock(
  db: Db,
  ctx: WriteContext,
  input: ReceiveInput,
): Promise<string> {
  const plan = planPurchase({
    zarPerUsdE4: input.zarPerUsdE4,
    extraCostsZarCents: input.extraCostsZarCents,
    lines: input.lines,
  });
  if (new Set(input.lines.map((l) => l.productId)).size !== input.lines.length) {
    throw new PurchaseError("Each product once per purchase: combine the lines");
  }

  const purchaseId = ctx.newId();
  await db.transaction(async () => {
    await insertRow(db, ctx, "purchases", {
      id: purchaseId,
      ...shared(ctx),
      supplier_id: input.supplierId,
      purchased_on: input.purchasedOn,
      currency: "ZAR",
      zar_per_usd_e4: input.zarPerUsdE4,
      goods_total_zar_cents: plan.goodsTotalZarCents,
      extra_costs_zar_cents: plan.extraCostsZarCents,
      status: "received",
      void_reason: null,
      note: input.note,
    });

    for (const line of plan.lines) {
      const lineId = ctx.newId();
      await insertRow(db, ctx, "purchase_lines", {
        id: lineId,
        ...shared(ctx),
        purchase_id: purchaseId,
        product_id: line.productId,
        packs: line.packs,
        pack_size: line.packSize,
        loose_units: line.looseUnits,
        units: line.units,
        unit_cost_zar_cents: line.unitCostZarCents,
        allocated_extra_zar_cents: line.allocatedExtraZarCents,
        landed_unit_cost_usd_cents: line.landedUnitCostUsdCents,
      });
      await insertRow(db, ctx, "stock_movements", {
        id: ctx.newId(),
        ...shared(ctx),
        product_id: line.productId,
        occurred_at: ctx.now,
        qty: line.units,
        type: "purchase",
        unit_cost_usd_cents: line.landedUnitCostUsdCents,
        ref_table: "purchase_lines",
        ref_id: lineId,
        reason: null,
      });

      const product = await db.first<{ list: number | null; pack: number }>(
        "select list_cost_zar_cents as list, pack_size as pack from products where id = $id",
        { $id: line.productId },
      );
      if (product && (product.list !== line.unitCostZarCents || product.pack !== line.packSize)) {
        await updateRow(db, ctx, "products", line.productId, {
          list_cost_zar_cents: line.unitCostZarCents,
          pack_size: line.packSize,
        });
      }
      await refreshAverageCache(db, line.productId);
    }
  });
  return purchaseId;
}

export interface PurchaseListItem {
  readonly id: string;
  readonly purchasedOn: string;
  readonly supplierName: string | null;
  readonly status: "draft" | "received" | "voided";
  readonly landedTotalZarCents: number;
  readonly zarPerUsdE4: number;
  readonly units: number;
}

async function queryPurchases(
  db: Db,
  filter: { readonly id?: string; readonly limit: number },
): Promise<PurchaseListItem[]> {
  const rows = await db.all<{
    id: string;
    purchased_on: string;
    supplier_name: string | null;
    status: PurchaseListItem["status"];
    goods: number;
    extra: number;
    rate: number;
    units: number;
  }>(
    `select p.id, p.purchased_on, s.name as supplier_name, p.status,
            p.goods_total_zar_cents as goods, p.extra_costs_zar_cents as extra, p.zar_per_usd_e4 as rate,
            coalesce((select sum(l.units) from purchase_lines l where l.purchase_id = p.id and l.deleted_at is null), 0) as units
     from purchases p left join suppliers s on s.id = p.supplier_id
     where p.deleted_at is null and ($id is null or p.id = $id)
     order by p.purchased_on desc, p.created_at desc
     limit $limit`,
    { $limit: filter.limit, $id: filter.id ?? null },
  );
  return rows.map((r) => ({
    id: r.id,
    purchasedOn: r.purchased_on,
    supplierName: r.supplier_name,
    status: r.status,
    landedTotalZarCents: r.goods + r.extra,
    zarPerUsdE4: r.rate,
    units: r.units,
  }));
}

export function listPurchases(db: Db, limit = 100): Promise<PurchaseListItem[]> {
  return queryPurchases(db, { limit });
}

export interface PurchaseDetail extends PurchaseListItem {
  readonly goodsTotalZarCents: number;
  readonly extraCostsZarCents: number;
  readonly note: string | null;
  readonly voidReason: string | null;
  readonly lines: readonly {
    readonly id: string;
    readonly productId: string;
    readonly productName: string;
    readonly packs: number;
    readonly packSize: number;
    readonly looseUnits: number;
    readonly units: number;
    readonly unitCostZarCents: number;
    readonly allocatedExtraZarCents: number;
    readonly landedUnitCostUsdCents: number;
  }[];
}

export async function loadPurchase(db: Db, id: string): Promise<PurchaseDetail | null> {
  const [head] = await queryPurchases(db, { id, limit: 1 });
  if (!head) return null;
  const extra = await db.first<{
    goods: number;
    extra: number;
    note: string | null;
    void_reason: string | null;
  }>(
    `select goods_total_zar_cents as goods, extra_costs_zar_cents as extra, note, void_reason
     from purchases where id = $id`,
    { $id: id },
  );
  const lines = await db.all<{
    id: string;
    product_id: string;
    product_name: string | null;
    packs: number;
    pack_size: number;
    loose_units: number;
    units: number;
    unit_cost_zar_cents: number;
    allocated_extra_zar_cents: number;
    landed_unit_cost_usd_cents: number;
  }>(
    `select l.id, l.product_id, p.name as product_name, l.packs, l.pack_size, l.loose_units, l.units,
            l.unit_cost_zar_cents, l.allocated_extra_zar_cents, l.landed_unit_cost_usd_cents
     from purchase_lines l left join products p on p.id = l.product_id
     where l.purchase_id = $id and l.deleted_at is null order by l.rowid`,
    { $id: id },
  );
  return {
    ...head,
    goodsTotalZarCents: extra?.goods ?? 0,
    extraCostsZarCents: extra?.extra ?? 0,
    note: extra?.note ?? null,
    voidReason: extra?.void_reason ?? null,
    lines: lines.map((l) => ({
      id: l.id,
      productId: l.product_id,
      productName: l.product_name ?? "Unknown product",
      packs: l.packs,
      packSize: l.pack_size,
      looseUnits: l.loose_units,
      units: l.units,
      unitCostZarCents: l.unit_cost_zar_cents,
      allocatedExtraZarCents: l.allocated_extra_zar_cents,
      landedUnitCostUsdCents: l.landed_unit_cost_usd_cents,
    })),
  };
}

/**
 * A purchase entered wrongly: its units leave stock at their landed cost
 * (`purchase_void`, which also undoes their pull on the average) and the header
 * moves forward to `voided`. Re-enter it correctly as a new purchase.
 */
export async function voidPurchase(
  db: Db,
  ctx: WriteContext,
  purchaseId: string,
  rawReason: string,
): Promise<void> {
  const reason = cleanReason(rawReason);
  if (!reason) throw new PurchaseError("Say why the purchase is being voided");
  await db.transaction(async () => {
    const purchase = await loadPurchase(db, purchaseId);
    if (!purchase) throw new PurchaseError("Purchase not found");
    if (purchase.status !== "received") throw new PurchaseError("This purchase is already voided");
    for (const line of purchase.lines) {
      await insertRow(db, ctx, "stock_movements", {
        id: ctx.newId(),
        ...shared(ctx),
        product_id: line.productId,
        occurred_at: ctx.now,
        qty: -line.units,
        type: "purchase_void",
        unit_cost_usd_cents: line.landedUnitCostUsdCents,
        ref_table: "purchase_lines",
        ref_id: line.id,
        reason,
      });
    }
    await updateRow(db, ctx, "purchases", purchaseId, { status: "voided", void_reason: reason });
    for (const productId of new Set(purchase.lines.map((l) => l.productId))) {
      await refreshAverageCache(db, productId);
    }
  });
}
