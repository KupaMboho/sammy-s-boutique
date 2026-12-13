import { productFormSchema } from "@sammys/core";
import { describe, expect, it } from "vitest";
import type { WriteContext } from "../lib/db/writeLocal";
import { createCustomer, searchCustomers } from "../lib/customers/customers";
import { loadProduct, saveProduct, toFormInput } from "../lib/products/saveProduct";
import { listOpeningRows, recordOpeningCount } from "../lib/stock/openingStock";
import { testDb } from "./sqlite";

const DEVICE = "device-tablet";
let idSeq = 0;
const ctx = (now = "2026-12-13T09:00:00.000Z"): WriteContext => ({
  deviceId: DEVICE,
  now,
  newId: () => `id-${String(++idSeq).padStart(6, "0")}`,
});
const sharedCols = `'2026-12-01T00:00:00.000Z', '2026-12-01T00:00:00.000Z', null, '${DEVICE}'`;

async function fixture() {
  const { raw, db } = await testDb();
  raw.exec(`
    insert into settings (id, created_at, updated_at, deleted_at, device_id, business_name, tagline,
      default_zar_per_usd_e4) values ('settings', ${sharedCols}, 'Sammy''s Boutique', '', 180000);
    insert into categories (id, created_at, updated_at, deleted_at, device_id, key, name, sort_order)
      values ('cat-brushes', ${sharedCols}, 'files_brushes', 'Files & brushes', 4),
             ('cat-tools', ${sharedCols}, 'tools', 'Tools', 3);
    insert into products (id, created_at, updated_at, deleted_at, device_id, category_id, name,
      sell_price_usd_cents, list_cost_zar_cents, pack_size, needs_review, review_note)
      values ('brush', ${sharedCols}, 'cat-brushes', 'BG Acrylic Brush', 200, 600, 12, 1, 'Cost unconfirmed'),
             ('drill', ${sharedCols}, 'cat-tools', 'Rotary drill', null, null, 1, 1, null);
    insert into price_rules (id, created_at, updated_at, deleted_at, device_id, product_id, buy_qty, bundle_price_usd_cents)
      values ('rule-brush', ${sharedCols}, 'brush', 2, 300);
  `);
  return { raw, db };
}

describe("opening stock", () => {
  it("pre-fills cost from the list cost at the default rate, and counts once", async () => {
    const { raw, db } = await fixture();
    const rows = await listOpeningRows(db);
    // R6.00 at 18.00 = $0.33; the drill has no list cost.
    expect(rows.map((r) => [r.name, r.suggestedCostCents, r.counted])).toEqual([
      ["Rotary drill", null, false],
      ["BG Acrylic Brush", 33, false],
    ]);

    await recordOpeningCount(db, ctx(), "brush", 12, 33);
    expect(raw.prepare("select avg_cost_usd_cents from products where id = 'brush'").get()).toEqual(
      { avg_cost_usd_cents: 33 },
    );
    const after = await listOpeningRows(db);
    expect(after.find((r) => r.productId === "brush")).toMatchObject({ onHand: 12, counted: true });
    await expect(recordOpeningCount(db, ctx(), "brush", 3, 33)).rejects.toThrow(/already/);
    await expect(recordOpeningCount(db, ctx(), "drill", 0, null)).rejects.toThrow(/1 or more/);
  });
});

describe("saveProduct", () => {
  it("sets a missing price, confirms review and keeps the rule when unchanged", async () => {
    const { raw, db } = await fixture();
    const drill = await loadProduct(db, "drill");
    const form = productFormSchema.parse({
      ...toFormInput(drill),
      sellPrice: "45.00",
      needsReview: false,
    });
    await saveProduct(db, ctx(), "drill", form);
    expect(await loadProduct(db, "drill")).toMatchObject({
      sellPriceUsdCents: 4500,
      needsReview: false,
      category: "tools",
    });

    const brush = await loadProduct(db, "brush");
    await saveProduct(
      db,
      ctx(),
      "brush",
      productFormSchema.parse({ ...toFormInput(brush), needsReview: false }),
    );
    expect(await loadProduct(db, "brush")).toMatchObject({
      rule: { id: "rule-brush", qty: 2, priceUsdCents: 300 },
      reviewNote: null,
    });
    expect(raw.prepare("select count(*) as n from price_rules").get()).toEqual({ n: 1 });
  });

  it("changing a multi-buy switches the old rule off rather than deleting it", async () => {
    const { raw, db } = await fixture();
    const brush = await loadProduct(db, "brush");
    await saveProduct(
      db,
      ctx(),
      "brush",
      productFormSchema.parse({ ...toFormInput(brush), multiBuyQty: "3", multiBuyPrice: "5.00" }),
    );
    expect(
      raw
        .prepare(
          "select buy_qty, bundle_price_usd_cents, is_active from price_rules order by buy_qty",
        )
        .all(),
    ).toEqual([
      { buy_qty: 2, bundle_price_usd_cents: 300, is_active: 0 },
      { buy_qty: 3, bundle_price_usd_cents: 500, is_active: 1 },
    ]);
    expect((await loadProduct(db, "brush"))?.rule).toMatchObject({ qty: 3, priceUsdCents: 500 });
  });

  it("creates a new product with outbox entries", async () => {
    const { raw, db } = await fixture();
    const id = await saveProduct(
      db,
      ctx(),
      null,
      productFormSchema.parse({ ...toFormInput(null), name: "Nail glue", sellPrice: "1.50" }),
    );
    expect(await loadProduct(db, id)).toMatchObject({
      name: "Nail glue",
      sellPriceUsdCents: 150,
      category: "other",
      packSize: 1,
    });
    expect(
      raw.prepare(`select op from _outbox where "table" = 'products' and row_id = ?`).all(id),
    ).toEqual([{ op: "insert" }]);
  });
});

describe("customers", () => {
  it("creates and finds by name, phone or salon", async () => {
    const { db } = await fixture();
    await createCustomer(db, ctx(), {
      name: " Tari ",
      phone: "0771 234 567",
      businessName: "Glow Nails",
    });
    await createCustomer(db, ctx("2026-12-13T09:01:00.000Z"), {
      name: "Rudo",
      phone: "",
      businessName: "",
    });
    expect((await searchCustomers(db, "tar")).map((c) => c.name)).toEqual(["Tari"]);
    expect((await searchCustomers(db, "0771")).map((c) => c.name)).toEqual(["Tari"]);
    expect((await searchCustomers(db, "glow")).map((c) => c.name)).toEqual(["Tari"]);
    expect((await searchCustomers(db, "")).map((c) => c.name)).toEqual(["Rudo", "Tari"]);
    await expect(
      createCustomer(db, ctx(), { name: " ", phone: "", businessName: "" }),
    ).rejects.toThrow();
  });
});
