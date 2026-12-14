import { OWNER_STAFF_ID, productFormSchema } from "@sammys/core";
import { describe, expect, it } from "vitest";
import { readMembership } from "../src/lib/membership";
import { activeRule, productChanges } from "../src/lib/productWrites";
import type { Category, Movement, PriceRule, Product } from "../src/lib/rows";
import { AdjustmentError, adjustmentChange } from "../src/lib/stockWrites";
import { type WriteContext, firstFailure, insertOf, updateOf } from "../src/lib/write";

const NOW = "2026-12-15T09:00:00.000Z";

function ctx(serverHasRoles = true): WriteContext {
  let n = 0;
  return {
    now: NOW,
    newId: () => `id-${++n}`,
    membership: { staffId: "staff-1", serverHasRoles },
  };
}

const shared = { created_at: NOW, updated_at: NOW, deleted_at: null, device_id: "phone" };

describe("insertOf / updateOf", () => {
  it("adds the shared columns, who wrote it, and turns flags into booleans", () => {
    const m = insertOf(ctx(), "products", { id: "p1", name: "Primer", is_active: 1, needs_review: 0 });
    expect(m).toEqual({
      id: "id-1",
      table: "products",
      op: "insert",
      payload: {
        id: "p1",
        created_at: NOW,
        updated_at: NOW,
        deleted_at: null,
        device_id: "web",
        staff_id: "staff-1",
        name: "Primer",
        is_active: true,
        needs_review: false,
      },
    });
  });

  it("leaves staff_id out while the server has no staff columns", () => {
    const m = insertOf(ctx(false), "expenses", { amount_usd_cents: 500 });
    expect(m.payload).not.toHaveProperty("staff_id");
    expect(m.payload.id).toBe("id-1");
  });

  it("updates only the given columns plus updated_at", () => {
    expect(updateOf(ctx(), "price_rules", "r1", { is_active: 0 }).payload).toEqual({
      id: "r1",
      is_active: false,
      updated_at: NOW,
    });
  });

  it("explains the first refused change", () => {
    const c = ctx();
    const ms = [insertOf(c, "expenses", {}), insertOf(c, "expenses", {})];
    expect(firstFailure(ms, ms.map((m) => ({ id: m.id, ok: true })))).toBeNull();
    expect(
      firstFailure(ms, [
        { id: ms[0]?.id ?? "", ok: true },
        { id: ms[1]?.id ?? "", ok: false, error: 'new row violates row-level security policy for table "expenses"' },
      ]),
    ).toBe("Your role is not allowed to make this change.");
    expect(firstFailure(ms, [])).toMatch(/did not answer/);
  });
});

describe("readMembership", () => {
  it("reads the role and staff row", () => {
    expect(readMembership("u1", { business_id: "b1", role: "manager", staff_id: "s1" }, null)).toEqual({
      kind: "member",
      membership: { userId: "u1", businessId: "b1", role: "manager", staffId: "s1", serverHasRoles: true },
    });
  });

  it("gives the owner without a linked row the fixed owner staff id", () => {
    const r = readMembership("u1", { business_id: "u1", role: "owner", staff_id: null }, null);
    expect(r.kind === "member" && r.membership.staffId).toBe(OWNER_STAFF_ID);
  });

  it("refuses a switched-off login and an unknown role", () => {
    expect(readMembership("u1", { business_id: null, role: null, staff_id: null }, null)).toEqual({ kind: "no_access" });
    expect(readMembership("u1", { business_id: "b1", role: "admin" }, null)).toEqual({ kind: "no_access" });
  });

  it("treats a server without the roles update as the owner of their own rows", () => {
    const r = readMembership("u1", null, { code: "PGRST202" });
    expect(r).toEqual({
      kind: "member",
      membership: { userId: "u1", businessId: "u1", role: "owner", staffId: null, serverHasRoles: false },
    });
  });

  it("fails loudly on any other error", () => {
    expect(() => readMembership("u1", null, { code: "500" })).toThrow(/access/);
  });
});

const category: Category = { ...shared, id: "c-gels", key: "gels", name: "Gels", sort_order: 1 };
const product: Product = {
  ...shared,
  id: "p1",
  category_id: "c-gels",
  name: "Gel",
  brand_code: null,
  variant: null,
  sell_price_usd_cents: 500,
  list_cost_zar_cents: null,
  pack_size: 1,
  reorder_level: null,
  is_active: 1,
  needs_review: 1,
  review_note: "price from list",
};
const rule: PriceRule = { ...shared, id: "r1", product_id: "p1", buy_qty: 3, bundle_price_usd_cents: 1200, is_active: 1 };

const form = (over: Record<string, unknown> = {}) =>
  productFormSchema.parse({
    name: "Gel",
    variant: "",
    category: "gels",
    sellPrice: "5.00",
    multiBuyQty: "3",
    multiBuyPrice: "12.00",
    listCostZar: "",
    packSize: "1",
    reorderLevel: "",
    needsReview: false,
    ...over,
  });

describe("productChanges", () => {
  it("keeps an unchanged multi-buy and clears the review note once checked", () => {
    const ms = productChanges(ctx(), product, rule, [category], form());
    expect(ms).toHaveLength(1);
    expect(ms[0]?.payload).toMatchObject({ id: "p1", needs_review: false, review_note: null, category_id: "c-gels" });
  });

  it("switches off the old rule and adds the new one when the deal changes", () => {
    const ms = productChanges(ctx(), product, rule, [category], form({ multiBuyPrice: "11.00" }));
    expect(ms.map((m) => [m.table, m.op])).toEqual([
      ["products", "update"],
      ["price_rules", "update"],
      ["price_rules", "insert"],
    ]);
    expect(ms[1]?.payload).toMatchObject({ id: "r1", is_active: false });
    expect(ms[2]?.payload).toMatchObject({ product_id: "p1", buy_qty: 3, bundle_price_usd_cents: 1100, is_active: true });
  });

  it("creates a product without a cost cache (each device computes its own)", () => {
    const ms = productChanges(ctx(), null, null, [category], form({ multiBuyQty: "", multiBuyPrice: "" }));
    expect(ms).toHaveLength(1);
    expect(ms[0]?.op).toBe("insert");
    expect(ms[0]?.payload).toMatchObject({ avg_cost_usd_cents: null, is_active: true });
  });

  it("finds the active rule", () => {
    expect(activeRule([{ ...rule, is_active: 0 }, rule], "p1")).toBe(rule);
    expect(activeRule([{ ...rule, deleted_at: NOW }], "p1")).toBeNull();
  });
});

describe("adjustmentChange", () => {
  const move = (id: string, qty: number, type: Movement["type"], cost: number | null): Movement => ({
    ...shared,
    id,
    product_id: "p1",
    occurred_at: NOW,
    qty,
    type,
    unit_cost_usd_cents: cost,
    ref_table: null,
    ref_id: null,
    reason: null,
  });
  const ledger = [move("m1", 10, "opening", 200), move("m2", -3, "sale", null)];

  it("records a recount as the difference, at the average cost", () => {
    const m = adjustmentChange(ctx(), "p1", ledger, { kind: "adjust_count", entered: 5, note: "" });
    expect(m.payload).toMatchObject({ qty: -2, type: "adjust_count", unit_cost_usd_cents: 200, reason: "Recount" });
  });

  it("takes damaged units out", () => {
    const m = adjustmentChange(ctx(), "p1", ledger, { kind: "damaged", entered: 2, note: "dropped" });
    expect(m.payload).toMatchObject({ qty: -2, reason: "dropped" });
  });

  it("refuses a recount that changes nothing", () => {
    expect(() => adjustmentChange(ctx(), "p1", ledger, { kind: "adjust_count", entered: 7, note: "" })).toThrow(
      AdjustmentError,
    );
  });
});
