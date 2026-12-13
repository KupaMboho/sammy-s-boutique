import {
  type PriceListItem,
  type PriceListRef,
  type PriceScope,
  type PriceScopeType,
  type QtyTier,
  type RepriceQuote,
  resolveVariantPrices,
  selectPriceListScoped,
} from "@sammys/core";
import { getDb } from "../db";

/**
 * What an institution's prices are, for a cart already in progress.
 *
 * The product grid is priced before anyone knows who is buying (ADR-016), so a
 * negotiated rate can only be applied once a customer is chosen at checkout.
 * This builds the lookup that does it, from the tablet's own database — so a
 * Wits graduate gets the Wits price with the network down, exactly as they
 * would online.
 *
 * Since ADR-020 the answer usually comes from a *group* rather than from the
 * institution itself: the supplier sheets price UNISA, UJ, Wits, UP, UFS and
 * NWU identically, so one list covers all six. Reading only lists aimed at the
 * exact institution — which is what this did before — would have found nothing
 * for any of them and charged every graduate the walk-in price.
 *
 * Returns a function rather than a map so the caller cannot accidentally treat
 * "this list does not price that variant" as "this variant is free".
 */
export async function institutionQuoteLookup(
  institutionId: string | null,
  onDate: string,
): Promise<(variantId: string, kind?: "sale" | "hire", quantity?: number) => RepriceQuote | null> {
  const db = await getDb();

  const institution = await db.getFirstAsync<{ price_group_id: string | null }>(
    `select price_group_id from institutions where id = $id`,
    { $id: institutionId },
  );
  const institutionGroupId = institution?.price_group_id ?? null;

  const listRows = await db.getAllAsync<{
    id: string;
    institution_id: string | null;
    effective_from: string;
    effective_to: string | null;
    is_active: number;
  }>(`select id, institution_id, effective_from, effective_to, is_active from price_lists`);

  const scopeRows = await db.getAllAsync<{
    price_list_id: string;
    scope_type: string;
    scope_id: string | null;
  }>(`select price_list_id, scope_type, scope_id from price_list_scopes`);

  const scopesByList = new Map<string, PriceScope[]>();
  for (const row of scopeRows) {
    scopesByList.set(row.price_list_id, [
      ...(scopesByList.get(row.price_list_id) ?? []),
      { scopeType: row.scope_type as PriceScopeType, scopeId: row.scope_id },
    ]);
  }

  const lists: PriceListRef[] = listRows.map((row) => ({
    id: row.id,
    scopes: scopesByList.get(row.id) ?? [],
    institutionId: row.institution_id,
    effectiveFrom: row.effective_from,
    effectiveTo: row.effective_to,
    isActive: row.is_active === 1,
  }));

  const chosen = selectPriceListScoped(lists, { institutionId, institutionGroupId, onDate });

  // Global lists are deliberately NOT skipped, and neither is a walk-in.
  //
  // They used to be: the grid had already applied the general list, so
  // re-applying it changed nothing while implying a special rate had been found
  // (ADR-019). That reasoning predates quantity breaks. The grid prices a single
  // unit, so a global list carrying a 10+ break — which is exactly how the
  // pre-school gowns are priced — would never have fired, and a school ordering
  // forty would have paid the single-gown rate.
  //
  // Nothing now implies a rate that was not found, because repriceLines reports
  // only prices that actually moved. A global list that agrees with the grid
  // produces no change and no notice, which is what the guard was reaching for.
  if (chosen === null) return () => null;

  const itemRows = await db.getAllAsync<{
    id: string;
    price_list_id: string;
    variant_id: string;
    sale_price_cents: number | null;
    hire_price_cents: number | null;
    deposit_cents: number | null;
  }>(
    `select id, price_list_id, variant_id, sale_price_cents, hire_price_cents, deposit_cents
     from price_list_items where price_list_id = $id`,
    { $id: chosen.list.id },
  );

  // Named placeholders, matching every other in-clause query on this device.
  // expo-sqlite accepts positional params too, but one style throughout is one
  // fewer thing to get wrong, and this is the style the rest of the code proves.
  const tierRows =
    itemRows.length === 0
      ? []
      : await db.getAllAsync<{
          price_list_item_id: string;
          min_qty: number;
          sale_price_cents: number | null;
        }>(
          `select price_list_item_id, min_qty, sale_price_cents from price_list_item_tiers
           where price_list_item_id in (${itemRows.map((_row, index) => `$id${index}`).join(",")})`,
          Object.fromEntries(itemRows.map((row, index) => [`$id${index}`, row.id])),
        );

  const tiersByItem = new Map<string, QtyTier[]>();
  for (const row of tierRows) {
    tiersByItem.set(row.price_list_item_id, [
      ...(tiersByItem.get(row.price_list_item_id) ?? []),
      { minQty: row.min_qty, salePriceCents: row.sale_price_cents },
    ]);
  }

  const byVariant = new Map<string, PriceListItem>(
    itemRows.map((row) => [
      row.variant_id,
      {
        priceListId: row.price_list_id,
        variantId: row.variant_id,
        salePriceCents: row.sale_price_cents,
        hirePriceCents: row.hire_price_cents,
        depositCents: row.deposit_cents,
        tiers: tiersByItem.get(row.id) ?? [],
      },
    ]),
  );

  // A hire line must take the hire price and a sale line the sale price. Reading
  // the wrong one is not a rounding error — a hire priced at the sale figure
  // charges a graduate the full cost of a gown they are giving back.
  return (variantId: string, kind: "sale" | "hire" = "sale", quantity = 1) => {
    const item = byVariant.get(variantId);
    if (!item) return null;

    if (kind === "hire") {
      return { unitPriceCents: item.hirePriceCents, depositCentsPerUnit: item.depositCents };
    }

    // Quantity breaks apply to the sale price only, and the resolver is the one
    // from packages/core so the till and the portal cannot disagree about which
    // break wins. Base prices are null here on purpose: this quote says what the
    // *list* charges, and a null means the list sets nothing, leaving the cart's
    // existing walk-in price alone.
    const resolved = resolveVariantPrices(
      { salePriceCents: null, hirePriceCents: null, depositCents: null },
      item,
      quantity,
    );
    return { unitPriceCents: resolved.salePriceCents, depositCentsPerUnit: item.depositCents };
  };
}

/** Names why a price changed, for the "why this price?" line at the counter. */
export async function priceReasonFor(
  institutionId: string | null,
  onDate: string,
): Promise<string | null> {
  if (institutionId === null) return null;
  const db = await getDb();

  const row = await db.getFirstAsync<{ price_group_id: string | null; name: string }>(
    `select price_group_id, name from institutions where id = $id`,
    { $id: institutionId },
  );
  if (!row) return null;

  const listRows = await db.getAllAsync<{
    id: string;
    name: string;
    institution_id: string | null;
    effective_from: string;
    effective_to: string | null;
    is_active: number;
  }>(`select id, name, institution_id, effective_from, effective_to, is_active from price_lists`);
  const scopeRows = await db.getAllAsync<{
    price_list_id: string;
    scope_type: string;
    scope_id: string | null;
  }>(`select price_list_id, scope_type, scope_id from price_list_scopes`);

  const scopesByList = new Map<string, PriceScope[]>();
  for (const scope of scopeRows) {
    scopesByList.set(scope.price_list_id, [
      ...(scopesByList.get(scope.price_list_id) ?? []),
      { scopeType: scope.scope_type as PriceScopeType, scopeId: scope.scope_id },
    ]);
  }

  const chosen = selectPriceListScoped(
    listRows.map((list) => ({
      id: list.id,
      scopes: scopesByList.get(list.id) ?? [],
      institutionId: list.institution_id,
      effectiveFrom: list.effective_from,
      effectiveTo: list.effective_to,
      isActive: list.is_active === 1,
    })),
    { institutionId, institutionGroupId: row.price_group_id, onDate },
  );
  if (chosen === null || chosen.scope.scopeType === "global") return null;

  const listName = listRows.find((list) => list.id === chosen.list.id)?.name ?? "a price list";
  return chosen.scope.scopeType === "institution"
    ? `${row.name}'s own rate — "${listName}"`
    : `Group rate for ${row.name} — "${listName}"`;
}

/**
 * The quantity breaks in force, per variant, for showing a cashier what a
 * larger order would cost before they commit to it.
 *
 * Same list resolution as the quote above, so the hint and the price the
 * customer is eventually charged cannot disagree — a hint promising R270 that
 * checkout does not honour is worse than no hint.
 */
export async function loadQuantityBreaks(
  institutionId: string | null,
  onDate: string,
): Promise<ReadonlyMap<string, readonly QtyTier[]>> {
  const db = await getDb();

  const institution =
    institutionId === null
      ? null
      : await db.getFirstAsync<{ price_group_id: string | null }>(
          `select price_group_id from institutions where id = $id`,
          { $id: institutionId },
        );

  const listRows = await db.getAllAsync<{
    id: string;
    institution_id: string | null;
    effective_from: string;
    effective_to: string | null;
    is_active: number;
  }>(`select id, institution_id, effective_from, effective_to, is_active from price_lists`);
  const scopeRows = await db.getAllAsync<{
    price_list_id: string;
    scope_type: string;
    scope_id: string | null;
  }>(`select price_list_id, scope_type, scope_id from price_list_scopes`);

  const scopesByList = new Map<string, PriceScope[]>();
  for (const scope of scopeRows) {
    scopesByList.set(scope.price_list_id, [
      ...(scopesByList.get(scope.price_list_id) ?? []),
      { scopeType: scope.scope_type as PriceScopeType, scopeId: scope.scope_id },
    ]);
  }

  const chosen = selectPriceListScoped(
    listRows.map((row) => ({
      id: row.id,
      scopes: scopesByList.get(row.id) ?? [],
      institutionId: row.institution_id,
      effectiveFrom: row.effective_from,
      effectiveTo: row.effective_to,
      isActive: row.is_active === 1,
    })),
    { institutionId, institutionGroupId: institution?.price_group_id ?? null, onDate },
  );
  if (chosen === null) return new Map();

  const itemRows = await db.getAllAsync<{ id: string; variant_id: string }>(
    `select id, variant_id from price_list_items where price_list_id = $id`,
    { $id: chosen.list.id },
  );
  if (itemRows.length === 0) return new Map();

  const tierRows = await db.getAllAsync<{
    price_list_item_id: string;
    min_qty: number;
    sale_price_cents: number | null;
  }>(
    `select price_list_item_id, min_qty, sale_price_cents from price_list_item_tiers
     where price_list_item_id in (${itemRows.map((_row, index) => `$id${index}`).join(",")})`,
    Object.fromEntries(itemRows.map((row, index) => [`$id${index}`, row.id])),
  );

  const variantByItem = new Map(itemRows.map((row) => [row.id, row.variant_id]));
  const byVariant = new Map<string, QtyTier[]>();
  for (const row of tierRows) {
    const variantId = variantByItem.get(row.price_list_item_id);
    if (variantId === undefined) continue;
    byVariant.set(variantId, [
      ...(byVariant.get(variantId) ?? []),
      { minQty: row.min_qty, salePriceCents: row.sale_price_cents },
    ]);
  }
  for (const [variantId, tiers] of byVariant) {
    byVariant.set(variantId, [...tiers].sort((a, b) => a.minQty - b.minQty));
  }
  return byVariant;
}
