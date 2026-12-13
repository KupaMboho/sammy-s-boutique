import { describe, expect, it } from "vitest";
import {
  type BasePrices,
  type PriceListItem,
  type PriceListRef,
  type PriceScope,
  priceVariant,
  resolveVariantPrices,
  selectPriceList,
  selectPriceListScoped,
} from "./pricing";

const base: BasePrices = { salePriceCents: 120000, hirePriceCents: 25000, depositCents: 25000 };

function list(overrides: Partial<PriceListRef> = {}): PriceListRef {
  return {
    id: "list-general",
    institutionId: null,
    effectiveFrom: "2026-01-01",
    effectiveTo: null,
    isActive: true,
    ...overrides,
  };
}

function item(overrides: Partial<PriceListItem> = {}): PriceListItem {
  return {
    priceListId: "list-general",
    variantId: "v1",
    salePriceCents: null,
    hirePriceCents: null,
    depositCents: null,
    ...overrides,
  };
}

describe("selectPriceList", () => {
  it("returns null when a branch has no lists — the variant's own prices stand", () => {
    expect(selectPriceList([], { onDate: "2026-09-02" })).toBeNull();
  });

  it("ignores an inactive list", () => {
    expect(selectPriceList([list({ isActive: false })], { onDate: "2026-09-02" })).toBeNull();
  });

  it("ignores a list that has not started", () => {
    expect(selectPriceList([list({ effectiveFrom: "2026-12-01" })], { onDate: "2026-09-02" })).toBeNull();
  });

  it("ignores a list that has ended", () => {
    expect(selectPriceList([list({ effectiveTo: "2026-08-31" })], { onDate: "2026-09-02" })).toBeNull();
  });

  it("treats effective_to as inclusive — a list ending today still applies today", () => {
    // "These prices run to the 30th" means the 30th, not the 29th. Getting this
    // off by one day overcharges or undercharges every customer on that date.
    const chosen = selectPriceList([list({ effectiveTo: "2026-09-02" })], { onDate: "2026-09-02" });
    expect(chosen?.id).toBe("list-general");
  });

  it("applies a list that starts today when the date arrives as a timestamp", () => {
    // effective_from is timestamptz, so it reaches us as a full ISO timestamp.
    // Compared as raw strings, "2026-09-02T00:00:00+00:00" sorts after
    // "2026-09-02" — so a list starting today looked like it had not started,
    // and its prices would have appeared a day late every single time.
    const chosen = selectPriceList([list({ effectiveFrom: "2026-09-02T00:00:00+00:00" })], {
      onDate: "2026-09-02",
    });
    expect(chosen?.id).toBe("list-general");
  });

  it("honours a timestamped end date on its last day", () => {
    const chosen = selectPriceList([list({ effectiveTo: "2026-09-02T23:59:59+00:00" })], {
      onDate: "2026-09-02",
    });
    expect(chosen?.id).toBe("list-general");
  });

  it("prefers an institution's list over the general one", () => {
    const chosen = selectPriceList(
      [list(), list({ id: "list-uni", institutionId: "uni-1" })],
      { institutionId: "uni-1", onDate: "2026-09-02" },
    );
    expect(chosen?.id).toBe("list-uni");
  });

  it("never applies another institution's list", () => {
    // A negotiated university rate must not leak to a walk-in customer.
    const chosen = selectPriceList([list({ id: "list-uni", institutionId: "uni-1" })], {
      institutionId: "uni-2",
      onDate: "2026-09-02",
    });
    expect(chosen).toBeNull();
  });

  it("falls back to the general list for a customer with no institution", () => {
    const chosen = selectPriceList(
      [list(), list({ id: "list-uni", institutionId: "uni-1" })],
      { institutionId: null, onDate: "2026-09-02" },
    );
    expect(chosen?.id).toBe("list-general");
  });

  it("prefers the later effective_from when two general lists overlap", () => {
    const chosen = selectPriceList(
      [list({ id: "old", effectiveFrom: "2026-01-01" }), list({ id: "new", effectiveFrom: "2026-06-01" })],
      { onDate: "2026-09-02" },
    );
    expect(chosen?.id).toBe("new");
  });

  it("is deterministic when two lists tie completely", () => {
    // Same inputs must give the same price every time, not one that depends on
    // the order rows happened to come back in.
    const a = selectPriceList([list({ id: "aaa" }), list({ id: "bbb" })], { onDate: "2026-09-02" });
    const b = selectPriceList([list({ id: "bbb" }), list({ id: "aaa" })], { onDate: "2026-09-02" });
    expect(a?.id).toBe(b?.id);
  });
});

describe("resolveVariantPrices", () => {
  it("uses the variant's own prices when nothing overrides them", () => {
    expect(resolveVariantPrices(base, null)).toEqual({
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
    });
  });

  it("overrides only the fields the list actually sets", () => {
    const resolved = resolveVariantPrices(base, item({ hirePriceCents: 30000 }));
    expect(resolved.hirePriceCents).toBe(30000);
    expect(resolved.salePriceCents).toBe(base.salePriceCents);
    expect(resolved.depositCents).toBe(base.depositCents);
    expect(resolved.overridden).toBe(true);
    expect(resolved.priceListId).toBe("list-general");
  });

  it("an entry that sets nothing is not an override", () => {
    const resolved = resolveVariantPrices(base, item());
    expect(resolved.salePriceCents).toBe(base.salePriceCents);
    expect(resolved.hirePriceCents).toBe(base.hirePriceCents);
    expect(resolved.depositCents).toBe(base.depositCents);
    expect(resolved.overridden).toBe(false);
    expect(resolved.priceListId).toBeNull();
    // The list is still named: "list-general sets no price for this" is the
    // answer to "why this price", and staff get asked that at the counter.
    expect(resolved.explanation.priceListId).toBe("list-general");
    expect(resolved.explanation.salePriceSource).toBe("variant");
  });

  it("allows a branch to price something at zero", () => {
    // 0 is a real price, and `??` must not treat it as absent the way `||`
    // would. A free cap for a bulk order is a legitimate figure.
    const resolved = resolveVariantPrices(base, item({ hirePriceCents: 0 }));
    expect(resolved.hirePriceCents).toBe(0);
    expect(resolved.overridden).toBe(true);
  });

  it("keeps a null base when the list does not set it either", () => {
    const unpriced: BasePrices = { salePriceCents: null, hirePriceCents: null, depositCents: null };
    expect(resolveVariantPrices(unpriced, item()).salePriceCents).toBeNull();
  });
});

describe("priceVariant", () => {
  it("prices from the branch's list when one covers the variant", () => {
    const resolved = priceVariant({
      base,
      lists: [list()],
      items: [item({ salePriceCents: 99000 })],
      variantId: "v1",
      onDate: "2026-09-02",
    });
    expect(resolved.salePriceCents).toBe(99000);
    expect(resolved.overridden).toBe(true);
  });

  it("falls back to the variant when the list has no entry for it", () => {
    const resolved = priceVariant({
      base,
      lists: [list()],
      items: [item({ variantId: "somethingelse", salePriceCents: 1 })],
      variantId: "v1",
      onDate: "2026-09-02",
    });
    expect(resolved.salePriceCents).toBe(base.salePriceCents);
    expect(resolved.overridden).toBe(false);
  });

  it("does not take an entry belonging to a list that lost the selection", () => {
    // The regression that would matter most: reading the right variant's row
    // out of the wrong list, and charging a university rate to a walk-in.
    const resolved = priceVariant({
      base,
      lists: [list(), list({ id: "list-uni", institutionId: "uni-1" })],
      items: [item({ priceListId: "list-uni", salePriceCents: 50000 })],
      variantId: "v1",
      institutionId: null,
      onDate: "2026-09-02",
    });
    expect(resolved.salePriceCents).toBe(base.salePriceCents);
  });

  it("applies the institution's rate to that institution's customer", () => {
    const resolved = priceVariant({
      base,
      lists: [list(), list({ id: "list-uni", institutionId: "uni-1" })],
      items: [item({ priceListId: "list-uni", salePriceCents: 50000 })],
      variantId: "v1",
      institutionId: "uni-1",
      onDate: "2026-09-02",
    });
    expect(resolved.salePriceCents).toBe(50000);
    expect(resolved.priceListId).toBe("list-uni");
  });
});

// ---------------------------------------------------------------------------
// Scope specificity: institution beats group beats global.
// ---------------------------------------------------------------------------

function scoped(id: string, scope: PriceScope, overrides: Partial<PriceListRef> = {}): PriceListRef {
  return list({ id, scopes: [scope], institutionId: null, ...overrides });
}

const GLOBAL: PriceScope = { scopeType: "global", scopeId: null };
const GROUP_A: PriceScope = { scopeType: "institution_group", scopeId: "grp-a" };
const WITS: PriceScope = { scopeType: "institution", scopeId: "uni-wits" };

describe("selectPriceList — scope specificity", () => {
  const lists = [
    scoped("l-global", GLOBAL),
    scoped("l-group", GROUP_A),
    scoped("l-inst", WITS),
  ];

  it("an exact institution list beats the group it belongs to", () => {
    const chosen = selectPriceList(lists, {
      institutionId: "uni-wits",
      institutionGroupId: "grp-a",
      onDate: "2026-09-02",
    });
    expect(chosen?.id).toBe("l-inst");
  });

  it("a group list beats the global one for a member institution", () => {
    const chosen = selectPriceList([lists[0]!, lists[1]!], {
      institutionId: "uni-wits",
      institutionGroupId: "grp-a",
      onDate: "2026-09-02",
    });
    expect(chosen?.id).toBe("l-group");
  });

  it("falls to global for an institution in no group", () => {
    const chosen = selectPriceList(lists, {
      institutionId: "uni-other",
      institutionGroupId: null,
      onDate: "2026-09-02",
    });
    expect(chosen?.id).toBe("l-global");
  });

  it("falls to global for a walk-in with no institution at all, and does not throw", () => {
    const chosen = selectPriceList(lists, { onDate: "2026-09-02" });
    expect(chosen?.id).toBe("l-global");
  });

  it("never applies another institution's negotiated rate", () => {
    const chosen = selectPriceList([scoped("l-inst", WITS)], {
      institutionId: "uni-up",
      institutionGroupId: "grp-a",
      onDate: "2026-09-02",
    });
    expect(chosen).toBeNull();
  });

  it("never applies another group's rate", () => {
    const chosen = selectPriceList([scoped("l-group", GROUP_A)], {
      institutionId: "uni-tut",
      institutionGroupId: "grp-b",
      onDate: "2026-09-02",
    });
    expect(chosen).toBeNull();
  });

  it("specificity wins over date — an old group rate beats a global list published today", () => {
    // The negotiated rate is the deliberate figure; the general list is the
    // default. A new default must not silently overwrite a negotiation.
    const chosen = selectPriceList(
      [
        scoped("l-global", GLOBAL, { effectiveFrom: "2026-09-02" }),
        scoped("l-group", GROUP_A, { effectiveFrom: "2024-01-01" }),
      ],
      { institutionId: "uni-wits", institutionGroupId: "grp-a", onDate: "2026-09-02" },
    );
    expect(chosen?.id).toBe("l-group");
  });

  it("orders by date within a specificity tier, not across tiers", () => {
    const chosen = selectPriceList(
      [
        scoped("l-group-old", GROUP_A, { effectiveFrom: "2024-01-01" }),
        scoped("l-group-new", GROUP_A, { effectiveFrom: "2026-06-01" }),
      ],
      { institutionId: "uni-wits", institutionGroupId: "grp-a", onDate: "2026-09-02" },
    );
    expect(chosen?.id).toBe("l-group-new");
  });

  it("breaks a tie on id deterministically, whatever order the rows arrive in", () => {
    const one = scoped("aaa", GROUP_A);
    const two = scoped("bbb", GROUP_A);
    const opts = { institutionId: "uni-wits", institutionGroupId: "grp-a", onDate: "2026-09-02" };
    expect(selectPriceList([one, two], opts)?.id).toBe(selectPriceList([two, one], opts)?.id);
  });

  it("takes a list at its most specific matching scope when it carries several", () => {
    // A list aimed at both a group and one of its institutions must win at the
    // institution tier, not be judged on whichever scope row came back first.
    const both = list({ id: "l-both", scopes: [GROUP_A, WITS], institutionId: null });
    const chosen = selectPriceList([both, scoped("l-inst-only", WITS, { effectiveFrom: "2020-01-01" })], {
      institutionId: "uni-wits",
      institutionGroupId: "grp-a",
      onDate: "2026-09-02",
    });
    expect(chosen?.id).toBe("l-both");
  });

  it("ignores a non-matching scope rather than disqualifying the whole list", () => {
    const both = list({ id: "l-both", scopes: [GLOBAL, WITS], institutionId: null });
    const chosen = selectPriceList([both], {
      institutionId: "uni-up",
      institutionGroupId: null,
      onDate: "2026-09-02",
    });
    expect(chosen?.id).toBe("l-both");
  });

  it("reads the legacy institution_id when no scopes are supplied", () => {
    // Both apps still select the deprecated column. Until they move over, a
    // list must mean exactly what it means today.
    const chosen = selectPriceList([list({ id: "legacy", institutionId: "uni-wits" })], {
      institutionId: "uni-wits",
      onDate: "2026-09-02",
    });
    expect(chosen?.id).toBe("legacy");
  });

  it("reads the legacy institution_id when scopes comes back empty", () => {
    // An empty array is far more likely to be a missing join than a list
    // deliberately aimed at nobody. Falling back reproduces current behaviour;
    // reading it as global would leak an institution rate to walk-ins.
    const chosen = selectPriceList([list({ id: "legacy", institutionId: "uni-wits", scopes: [] })], {
      institutionId: "uni-up",
      onDate: "2026-09-02",
    });
    expect(chosen).toBeNull();
  });
});

describe("selectPriceListScoped", () => {
  it("reports which scope tier won, for the admin's 'why this price'", () => {
    const chosen = selectPriceListScoped([scoped("l-group", GROUP_A)], {
      institutionId: "uni-wits",
      institutionGroupId: "grp-a",
      onDate: "2026-09-02",
    });
    expect(chosen?.scope).toEqual(GROUP_A);
  });
});

// ---------------------------------------------------------------------------
// Quantity tiers, and null-vs-zero at every fallthrough point.
// ---------------------------------------------------------------------------

describe("quantity tiers", () => {
  const tiered = item({
    salePriceCents: 10000,
    tiers: [
      { minQty: 10, salePriceCents: 9000 },
      { minQty: 50, salePriceCents: 8000 },
    ],
  });

  it("uses the item price below the first tier", () => {
    const resolved = resolveVariantPrices(base, tiered, 9);
    expect(resolved.salePriceCents).toBe(10000);
    expect(resolved.explanation.tierMinQty).toBeNull();
    expect(resolved.explanation.salePriceSource).toBe("item");
  });

  it("applies a tier exactly at its boundary", () => {
    const resolved = resolveVariantPrices(base, tiered, 10);
    expect(resolved.salePriceCents).toBe(9000);
    expect(resolved.explanation.tierMinQty).toBe(10);
    expect(resolved.explanation.salePriceSource).toBe("tier");
  });

  it("stays on a tier between boundaries", () => {
    expect(resolveVariantPrices(base, tiered, 49).salePriceCents).toBe(9000);
  });

  it("uses the highest tier above the last boundary", () => {
    const resolved = resolveVariantPrices(base, tiered, 500);
    expect(resolved.salePriceCents).toBe(8000);
    expect(resolved.explanation.tierMinQty).toBe(50);
  });

  it("takes tiers in whatever order they arrive", () => {
    const shuffled = item({
      salePriceCents: 10000,
      tiers: [
        { minQty: 50, salePriceCents: 8000 },
        { minQty: 10, salePriceCents: 9000 },
      ],
    });
    expect(resolveVariantPrices(base, shuffled, 60).salePriceCents).toBe(8000);
  });

  it("defaults to quantity 1 so an untiered call is unchanged", () => {
    expect(resolveVariantPrices(base, tiered).salePriceCents).toBe(10000);
  });

  it("a tier with a null price falls through to the item, not to a cheaper tier", () => {
    // The tier still wins on quantity; only its price is absent. Skipping it
    // for the tier below would sell fifty at the price of ten.
    const withNull = item({
      salePriceCents: 10000,
      tiers: [
        { minQty: 10, salePriceCents: 9000 },
        { minQty: 50, salePriceCents: null },
      ],
    });
    const resolved = resolveVariantPrices(base, withNull, 60);
    expect(resolved.salePriceCents).toBe(10000);
    expect(resolved.explanation.tierMinQty).toBe(50);
    expect(resolved.explanation.salePriceSource).toBe("item");
  });

  it("a null tier over a null item falls all the way through to the variant", () => {
    const withNull = item({ salePriceCents: null, tiers: [{ minQty: 10, salePriceCents: null }] });
    const resolved = resolveVariantPrices(base, withNull, 20);
    expect(resolved.salePriceCents).toBe(base.salePriceCents);
    expect(resolved.explanation.salePriceSource).toBe("variant");
    expect(resolved.overridden).toBe(false);
  });

  it("a tier price of zero is a real price and survives the fallthrough", () => {
    // The single most likely regression in this change: `||` here would charge
    // full price for something the owner agreed to give away on a bulk order.
    const free = item({ salePriceCents: 10000, tiers: [{ minQty: 100, salePriceCents: 0 }] });
    const resolved = resolveVariantPrices(base, free, 100);
    expect(resolved.salePriceCents).toBe(0);
    expect(resolved.explanation.salePriceSource).toBe("tier");
    expect(resolved.overridden).toBe(true);
  });

  it("an item price of zero is not overwritten by the variant", () => {
    const free = item({ salePriceCents: 0 });
    const resolved = resolveVariantPrices(base, free, 1);
    expect(resolved.salePriceCents).toBe(0);
    expect(resolved.explanation.salePriceSource).toBe("item");
  });

  it("a zero item price stands under a null tier", () => {
    const free = item({ salePriceCents: 0, tiers: [{ minQty: 5, salePriceCents: null }] });
    expect(resolveVariantPrices(base, free, 5).salePriceCents).toBe(0);
  });

  it("a deposit of zero is a real figure, not an absent one", () => {
    const resolved = resolveVariantPrices(base, item({ depositCents: 0 }));
    expect(resolved.depositCents).toBe(0);
    expect(resolved.explanation.depositSource).toBe("item");
    expect(resolved.overridden).toBe(true);
  });

  it("tiers never touch the hire price or the deposit", () => {
    const resolved = resolveVariantPrices(base, tiered, 100);
    expect(resolved.hirePriceCents).toBe(base.hirePriceCents);
    expect(resolved.depositCents).toBe(base.depositCents);
    expect(resolved.explanation.hirePriceSource).toBe("variant");
    expect(resolved.explanation.depositSource).toBe("variant");
  });
});

describe("priceVariant — end to end", () => {
  it("prices a bulk order from the institution's list at the right tier", () => {
    const resolved = priceVariant({
      base,
      lists: [scoped("l-global", GLOBAL), scoped("l-group", GROUP_A)],
      items: [
        item({ priceListId: "l-global", salePriceCents: 120000 }),
        item({
          priceListId: "l-group",
          salePriceCents: 100000,
          tiers: [{ minQty: 10, salePriceCents: 90000 }],
        }),
      ],
      variantId: "v1",
      institutionId: "uni-wits",
      institutionGroupId: "grp-a",
      quantity: 12,
      onDate: "2026-09-02",
    });
    expect(resolved.salePriceCents).toBe(90000);
    expect(resolved.explanation).toEqual({
      priceListId: "l-group",
      scopeType: "institution_group",
      scopeId: "grp-a",
      tierMinQty: 10,
      salePriceSource: "tier",
      hirePriceSource: "variant",
      depositSource: "variant",
    });
  });

  it("does not read a tier out of a list that lost the selection", () => {
    const resolved = priceVariant({
      base,
      lists: [scoped("l-global", GLOBAL), scoped("l-group", GROUP_A)],
      items: [
        item({ priceListId: "l-global", salePriceCents: 120000 }),
        item({ priceListId: "l-group", tiers: [{ minQty: 1, salePriceCents: 1 }] }),
      ],
      variantId: "v1",
      institutionId: "uni-other",
      institutionGroupId: null,
      quantity: 12,
      onDate: "2026-09-02",
    });
    expect(resolved.salePriceCents).toBe(120000);
    expect(resolved.explanation.priceListId).toBe("l-global");
  });

  it("is unchanged for a walk-in single sale with no lists at all", () => {
    const resolved = priceVariant({
      base,
      lists: [],
      items: [],
      variantId: "v1",
      onDate: "2026-09-02",
    });
    expect(resolved.salePriceCents).toBe(base.salePriceCents);
    expect(resolved.explanation.priceListId).toBeNull();
    expect(resolved.explanation.scopeType).toBeNull();
  });
});
