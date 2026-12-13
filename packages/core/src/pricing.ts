/**
 * Which price applies, here, today, for this graduate, at this quantity.
 *
 * A variant carries base prices on itself. A price list may override them
 * (`price_lists` + `price_list_items`), scoped to a date range and — via
 * `price_list_scopes` — to one institution, to a group of institutions that
 * share a rate, or to everybody. A `price_list_item_tiers` row may override
 * again at a quantity break. So "the price of a Bachelor Gown" is not a
 * property of the gown: it is a question about a gown *for a customer*, *on a
 * day*, *in this quantity*, and every one of those can change the answer.
 *
 * This module answers it. It touches money, so per CLAUDE.md it lives in
 * packages/core as pure functions and is unit tested — nothing here reads a
 * database or knows one exists.
 *
 * The one rule that must survive every change in this file: `null` means "not
 * overridden, fall through", and `0` means a real price of zero. They are not
 * interchangeable at any fallthrough point, and `??` is used rather than `||`
 * everywhere for exactly that reason.
 */

import type { Cents } from "./money";

/** How narrowly a list is aimed. Mirrors `ebc.price_scope_type`. */
export type PriceScopeType = "global" | "institution_group" | "institution";

export interface PriceScope {
  readonly scopeType: PriceScopeType;
  /** An institution id, a group id, or null for `global`. */
  readonly scopeId: string | null;
}

/** A candidate price list, already filtered to the branch by the caller's query. */
export interface PriceListRef {
  readonly id: string;
  /**
   * Every scope this list is aimed at. A list may carry more than one — say a
   * rate negotiated with two institutions — and it applies at the most specific
   * one that matches. Scopes that do not match are simply ignored.
   *
   * Omitted or empty falls back to `institutionId` below, so a caller that has
   * not been moved onto `price_list_scopes` yet keeps its current behaviour.
   */
  readonly scopes?: readonly PriceScope[];
  /**
   * @deprecated Superseded by `scopes`. Read only when `scopes` is absent or
   * empty: null means global, a value means that one institution — exactly what
   * this field meant before `price_list_scopes` existed. Remove once both apps
   * select scopes.
   */
  readonly institutionId?: string | null;
  /** timestamptz from the database; only the date part is compared. */
  readonly effectiveFrom: string;
  /** timestamptz, or null for "no end". Only the date part is compared. */
  readonly effectiveTo: string | null;
  readonly isActive: boolean;
}

/**
 * A quantity break within a price list item.
 *
 * Only the sale price tiers: the supplier sheets discount bulk *purchases*, and
 * nobody hires forty gowns at a discount. Hire and deposit therefore have no
 * tier to come from, which is why their source can never be "tier".
 */
export interface QtyTier {
  /** Applies from this quantity upwards. At least 1, matching the DB check. */
  readonly minQty: number;
  /** null keeps its usual meaning: not overridden, fall through to the item. */
  readonly salePriceCents: Cents | null;
}

/** One variant's entry in a price list. A null field is "not overridden". */
export interface PriceListItem {
  readonly priceListId: string;
  readonly variantId: string;
  readonly salePriceCents: Cents | null;
  readonly hirePriceCents: Cents | null;
  readonly depositCents: Cents | null;
  /** Quantity breaks for this item, in any order. */
  readonly tiers?: readonly QtyTier[];
}

/** The variant's own prices — the fallback when nothing overrides them. */
export interface BasePrices {
  readonly salePriceCents: Cents | null;
  readonly hirePriceCents: Cents | null;
  readonly depositCents: Cents | null;
}

/** Where a figure actually came from, for showing staff why a price is what it is. */
export type PriceSource = "tier" | "item" | "variant";

export interface PriceExplanation {
  /** The list that won, or null when the variant's own prices stood. */
  readonly priceListId: string | null;
  /** Why that list won — the scope tier it matched on. */
  readonly scopeType: PriceScopeType | null;
  readonly scopeId: string | null;
  /** The `minQty` of the quantity break that applied, or null if none did. */
  readonly tierMinQty: number | null;
  readonly salePriceSource: PriceSource;
  /** Never "tier" — tiers carry no hire price. */
  readonly hirePriceSource: Exclude<PriceSource, "tier">;
  readonly depositSource: Exclude<PriceSource, "tier">;
}

export interface ResolvedPrices {
  readonly salePriceCents: Cents | null;
  readonly hirePriceCents: Cents | null;
  readonly depositCents: Cents | null;
  /** Which list supplied any overridden figure, for showing the cashier why. */
  readonly priceListId: string | null;
  /** True when at least one figure came from a price list rather than the variant. */
  readonly overridden: boolean;
  readonly explanation: PriceExplanation;
}

/**
 * The date part only.
 *
 * effective_from/to are timestamptz in the database, so they arrive as
 * "2026-09-02T00:00:00+00:00" while the comparison date is "2026-09-02".
 * Compared as raw strings the longer one sorts *after* the shorter, so a list
 * starting today read as not yet started — its prices would have appeared a day
 * late, every time.
 */
function dayOf(value: string): string {
  return value.slice(0, 10);
}

function isWithin(list: PriceListRef, onDate: string): boolean {
  const from = dayOf(list.effectiveFrom);
  const to = list.effectiveTo === null ? null : dayOf(list.effectiveTo);
  if (from > onDate) return false;
  // effective_to is inclusive: a list ending today still applies today. A shop
  // told "these prices run to the 30th" means the 30th.
  return to === null || to >= onDate;
}

/**
 * The scopes to judge a list by.
 *
 * An empty or absent `scopes` is read as the legacy `institutionId` rather than
 * as "aimed at nothing". Treating it as nothing would silently switch off every
 * list belonging to a caller that has not been migrated yet; treating it as
 * global would silently apply an institution's negotiated rate to walk-ins.
 * Falling back to the old field does neither — it reproduces exactly what that
 * caller means today.
 */
function scopesOf(list: PriceListRef): readonly PriceScope[] {
  if (list.scopes !== undefined && list.scopes.length > 0) return list.scopes;
  const institutionId = list.institutionId ?? null;
  return institutionId === null
    ? [{ scopeType: "global", scopeId: null }]
    : [{ scopeType: "institution", scopeId: institutionId }];
}

/** Higher is more specific. 0 means the list does not apply to this customer at all. */
const SCOPE_RANK: Record<PriceScopeType, number> = {
  institution: 3,
  institution_group: 2,
  global: 1,
};

interface Audience {
  readonly institutionId: string | null;
  readonly institutionGroupId: string | null;
}

/** The most specific scope of this list that matches this customer, or null. */
function bestScope(list: PriceListRef, audience: Audience): PriceScope | null {
  let best: PriceScope | null = null;
  for (const scope of scopesOf(list)) {
    const matches =
      scope.scopeType === "global" ||
      (scope.scopeType === "institution" &&
        audience.institutionId !== null &&
        scope.scopeId === audience.institutionId) ||
      (scope.scopeType === "institution_group" &&
        audience.institutionGroupId !== null &&
        scope.scopeId === audience.institutionGroupId);
    if (!matches) continue;
    if (best === null || SCOPE_RANK[scope.scopeType] > SCOPE_RANK[best.scopeType]) best = scope;
  }
  return best;
}

export interface SelectedPriceList {
  readonly list: PriceListRef;
  /** The scope it won on, which is what the admin and the till display. */
  readonly scope: PriceScope;
}

/**
 * Picks the one list that applies, from those already scoped to a branch.
 *
 * Order of preference:
 *   1. Specificity, most specific first: a list aimed at this exact institution
 *      beats one aimed at a group it belongs to, which beats a general list.
 *      That is the whole point of institution pricing — a university's
 *      negotiated rate must not be lost behind the walk-in list. Specificity
 *      wins regardless of date: a group rate set years ago still beats a general
 *      list published this morning, because it was negotiated, not defaulted.
 *   2. Later `effectiveFrom` beats earlier, within a specificity tier. A newer
 *      price supersedes an older one that has not been closed off.
 *   3. Ties break on id, so the same inputs always give the same answer rather
 *      than depending on row order.
 *
 * Returns null when nothing applies, which is a normal state: a branch with no
 * price list simply uses the variant's own prices.
 */
export function selectPriceListScoped(
  lists: readonly PriceListRef[],
  options: {
    readonly institutionId?: string | null;
    readonly institutionGroupId?: string | null;
    readonly onDate: string;
  },
): SelectedPriceList | null {
  const audience: Audience = {
    institutionId: options.institutionId ?? null,
    institutionGroupId: options.institutionGroupId ?? null,
  };

  const eligible: SelectedPriceList[] = [];
  for (const list of lists) {
    if (!list.isActive || !isWithin(list, options.onDate)) continue;
    const scope = bestScope(list, audience);
    if (scope === null) continue;
    eligible.push({ list, scope });
  }
  if (eligible.length === 0) return null;

  return eligible.sort((a, b) => {
    const rank = SCOPE_RANK[b.scope.scopeType] - SCOPE_RANK[a.scope.scopeType];
    if (rank !== 0) return rank;
    const aFrom = dayOf(a.list.effectiveFrom);
    const bFrom = dayOf(b.list.effectiveFrom);
    if (aFrom !== bFrom) return aFrom < bFrom ? 1 : -1;
    return a.list.id < b.list.id ? -1 : 1;
  })[0]!;
}

/**
 * The list only. Kept because both apps call it and neither needs the scope
 * yet; `selectPriceListScoped` is the same decision with its reasoning attached.
 */
export function selectPriceList(
  lists: readonly PriceListRef[],
  options: {
    readonly institutionId?: string | null;
    readonly institutionGroupId?: string | null;
    readonly onDate: string;
  },
): PriceListRef | null {
  return selectPriceListScoped(lists, options)?.list ?? null;
}

/**
 * The quantity break that applies: the highest `minQty` at or below the line
 * quantity.
 *
 * The winning tier is chosen by quantity alone, before its price is looked at.
 * A tier with a null price is still the winning tier — it just falls through to
 * the item price. Skipping it and taking a lower priced tier instead would sell
 * ten at the price of five.
 */
function selectTier(tiers: readonly QtyTier[] | undefined, quantity: number): QtyTier | null {
  if (tiers === undefined || tiers.length === 0) return null;
  let best: QtyTier | null = null;
  for (const tier of tiers) {
    if (tier.minQty > quantity) continue;
    if (best === null || tier.minQty > best.minQty) best = tier;
  }
  return best;
}

function resolveWith(
  base: BasePrices,
  item: PriceListItem | null,
  quantity: number,
  scope: PriceScope | null,
): ResolvedPrices {
  if (item === null) {
    return {
      ...base,
      priceListId: null,
      overridden: false,
      explanation: {
        priceListId: null,
        scopeType: null,
        scopeId: null,
        tierMinQty: null,
        salePriceSource: "variant",
        hirePriceSource: "variant",
        depositSource: "variant",
      },
    };
  }

  const tier = selectTier(item.tiers, quantity);

  // Three steps, each `??` so a real 0 at any level stops the fallthrough.
  const salePriceCents = tier?.salePriceCents ?? item.salePriceCents ?? base.salePriceCents;
  const hirePriceCents = item.hirePriceCents ?? base.hirePriceCents;
  const depositCents = item.depositCents ?? base.depositCents;

  const salePriceSource: PriceSource =
    tier !== null && tier.salePriceCents !== null
      ? "tier"
      : item.salePriceCents !== null
        ? "item"
        : "variant";

  const overridden =
    salePriceSource !== "variant" || item.hirePriceCents !== null || item.depositCents !== null;

  return {
    salePriceCents,
    hirePriceCents,
    depositCents,
    priceListId: overridden ? item.priceListId : null,
    overridden,
    explanation: {
      // The list is named whenever one was consulted, even if every figure fell
      // through to the variant — "list X sets no price for this" is the answer
      // to "why this price", and a blank would look like no list was found.
      priceListId: item.priceListId,
      scopeType: scope?.scopeType ?? null,
      scopeId: scope?.scopeId ?? null,
      tierMinQty: tier?.minQty ?? null,
      salePriceSource,
      hirePriceSource: item.hirePriceCents !== null ? "item" : "variant",
      depositSource: item.depositCents !== null ? "item" : "variant",
    },
  };
}

/**
 * Merges a list's entry over the variant's own prices, field by field.
 *
 * A null on the item means "this list does not set that figure", so the
 * variant's own price stands. It deliberately does NOT mean "not available
 * here" — that would be an availability rule nobody has stated, and inventing
 * one would silently stop a branch selling something (CLAUDE.md rule 2). If
 * per-branch availability is ever wanted it needs its own flag and its own
 * decision.
 */
export function resolveVariantPrices(
  base: BasePrices,
  item: PriceListItem | null,
  quantity = 1,
): ResolvedPrices {
  return resolveWith(base, item, quantity, null);
}

/**
 * The whole question in one call: given a branch's lists and their items, what
 * does this variant cost this customer today, at this quantity?
 *
 * No institution supplied is the ordinary walk-in case, not an error: the
 * institution and group tiers simply match nothing and a global list wins.
 */
export function priceVariant(args: {
  readonly base: BasePrices;
  readonly lists: readonly PriceListRef[];
  readonly items: readonly PriceListItem[];
  readonly variantId: string;
  readonly institutionId?: string | null;
  readonly institutionGroupId?: string | null;
  readonly quantity?: number;
  readonly onDate: string;
}): ResolvedPrices {
  const quantity = args.quantity ?? 1;
  const selected = selectPriceListScoped(args.lists, {
    institutionId: args.institutionId ?? null,
    institutionGroupId: args.institutionGroupId ?? null,
    onDate: args.onDate,
  });
  if (selected === null) return resolveWith(args.base, null, quantity, null);

  const item =
    args.items.find((i) => i.priceListId === selected.list.id && i.variantId === args.variantId) ??
    null;
  return resolveWith(args.base, item, quantity, selected.scope);
}
