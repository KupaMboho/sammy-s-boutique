import { buildRestockList, expenseFormSchema, supplierFormSchema } from "@sammys/core";
import { describe, expect, it } from "vitest";
import type { Db } from "../lib/db/port";
import type { WriteContext } from "../lib/db/writeLocal";
import { deleteExpense, listExpenses, saveExpense } from "../lib/expenses/expenses";
import {
  listPurchases,
  loadPurchase,
  receiveStock,
  voidPurchase,
} from "../lib/purchases/purchases";
import { completeSale } from "../lib/sales/completeSale";
import { loadDefaultRate, rateHistory, setDefaultRate, todayInHarare } from "../lib/settings/fx";
import { adjustStock, loadRestockCandidates, movementHistory } from "../lib/stock/adjust";
import { recordOpeningCount } from "../lib/stock/openingStock";
import { listSuppliers, saveSupplier } from "../lib/suppliers/suppliers";
import { testDb } from "./sqlite";

const DEVICE = "device-phone";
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
    insert into _device (id, receipt_prefix, next_receipt_seq, created_at)
      values ('${DEVICE}', 'P', 1, '2026-12-01T00:00:00.000Z');
    insert into settings (id, created_at, updated_at, deleted_at, device_id, business_name, tagline,
      default_zar_per_usd_e4, low_stock_default)
      values ('settings', ${sharedCols}, 'Sammy''s Boutique', '', 180000, 3);
    insert into products (id, created_at, updated_at, deleted_at, device_id, name, sell_price_usd_cents,
      list_cost_zar_cents, pack_size, reorder_level)
      values ('primer', ${sharedCols}, 'BG Primer', 200, 1500, 24, null),
             ('oil', ${sharedCols}, 'Cuticle Oil', 200, 1500, 12, 10),
             ('drill', ${sharedCols}, 'Rotary drill', null, null, 1, 0);
  `);
  return { raw, db };
}

const product = (db: Db, id: string) =>
  db.first<{ avg: number | null; list: number | null; pack: number; on_hand: number }>(
    `select avg_cost_usd_cents as avg, list_cost_zar_cents as list, pack_size as pack,
            (select coalesce(sum(qty), 0) from stock_movements where product_id = $id) as on_hand
     from products where id = $id`,
    { $id: id },
  );

describe("receiveStock", () => {
  it("PLAN acceptance: 2 packs of 12 at R15 + R60 transport at 18.00 → 97c landed, average updated", async () => {
    const { db } = await fixture();
    const id = await receiveStock(db, ctx(), {
      supplierId: null,
      purchasedOn: "2026-12-11",
      zarPerUsdE4: 180_000,
      extraCostsZarCents: 6_000,
      note: null,
      lines: [{ productId: "oil", packs: 2, packSize: 12, looseUnits: 0, unitCostZarCents: 1_500 }],
    });
    const purchase = await loadPurchase(db, id);
    expect(purchase).toMatchObject({
      status: "received",
      goodsTotalZarCents: 36_000,
      extraCostsZarCents: 6_000,
      landedTotalZarCents: 42_000,
      units: 24,
    });
    expect(purchase?.lines[0]).toMatchObject({
      units: 24,
      allocatedExtraZarCents: 6_000,
      landedUnitCostUsdCents: 97,
    });
    expect(await product(db, "oil")).toMatchObject({ avg: 97, on_hand: 24, pack: 12 });
  });

  it("blends with opening stock and sales, and records the latest supplier price", async () => {
    const { db } = await fixture();
    await recordOpeningCount(db, ctx("2026-12-10T08:00:00.000Z"), "primer", 12, 33);
    await completeSale(db, ctx("2026-12-11T08:00:00.000Z"), {
      lines: [
        {
          productId: "primer",
          name: "BG Primer",
          qty: 8,
          unitPriceCents: 200,
          multiBuy: null,
          lineDiscount: null,
        },
      ],
      cartDiscount: null,
      customerId: null,
      locationNote: null,
      tenders: [{ method: "cash", amountCents: 1_600 }],
    });
    // 4 left @ 33 = 132; + 24 @ R17.50/18 (97) = 2328 → 2460 / 28 = 87.86 → 88
    await receiveStock(db, ctx("2026-12-12T08:00:00.000Z"), {
      supplierId: null,
      purchasedOn: "2026-12-12",
      zarPerUsdE4: 180_000,
      extraCostsZarCents: 3_000,
      note: null,
      lines: [
        { productId: "primer", packs: 1, packSize: 24, looseUnits: 0, unitCostZarCents: 1_625 },
      ],
    });
    // goods 24 × 16.25 = R390 + R30 = R420 / 24 = R17.50 → 97c
    expect(await product(db, "primer")).toMatchObject({ avg: 88, on_hand: 28, list: 1_625 });
  });

  it("rejects the same product twice and writes nothing", async () => {
    const { raw, db } = await fixture();
    const line = {
      productId: "oil",
      packs: 1,
      packSize: 12,
      looseUnits: 0,
      unitCostZarCents: 1_500,
    };
    await expect(
      receiveStock(db, ctx(), {
        supplierId: null,
        purchasedOn: "2026-12-11",
        zarPerUsdE4: 180_000,
        extraCostsZarCents: 0,
        note: null,
        lines: [line, line],
      }),
    ).rejects.toThrow(/once per purchase/);
    expect(raw.prepare("select count(*) as n from purchases").get()).toEqual({ n: 0 });
  });

  it("voiding a purchase takes its stock out and restores the earlier average", async () => {
    const { db } = await fixture();
    await recordOpeningCount(db, ctx("2026-12-10T08:00:00.000Z"), "oil", 10, 50);
    const id = await receiveStock(db, ctx("2026-12-11T08:00:00.000Z"), {
      supplierId: null,
      purchasedOn: "2026-12-11",
      zarPerUsdE4: 180_000,
      extraCostsZarCents: 0,
      note: null,
      lines: [
        { productId: "oil", packs: 0, packSize: 12, looseUnits: 10, unitCostZarCents: 1_620 },
      ],
    });
    // 1620 / 18 = 90c → (500 + 900) / 20 = 70
    expect((await product(db, "oil"))?.avg).toBe(70);
    await voidPurchase(db, ctx("2026-12-11T09:00:00.000Z"), id, "Typed the wrong rate");
    expect(await product(db, "oil")).toMatchObject({ avg: 50, on_hand: 10 });
    expect((await listPurchases(db))[0]).toMatchObject({ status: "voided" });
    await expect(voidPurchase(db, ctx(), id, "Again")).rejects.toThrow(/already voided/);
  });
});

describe("adjustStock", () => {
  it("recount moves the difference; losses take units out; matching counts are refused", async () => {
    const { db } = await fixture();
    await recordOpeningCount(db, ctx("2026-12-10T08:00:00.000Z"), "oil", 10, 50);
    expect(
      await adjustStock(db, ctx("2026-12-11T08:00:00.000Z"), {
        productId: "oil",
        kind: "adjust_count",
        entered: 8,
        note: null,
      }),
    ).toBe(-2);
    expect(
      await adjustStock(db, ctx("2026-12-11T09:00:00.000Z"), {
        productId: "oil",
        kind: "damaged",
        entered: 1,
        note: "Bottle cracked",
      }),
    ).toBe(-1);
    await expect(
      adjustStock(db, ctx(), { productId: "oil", kind: "adjust_count", entered: 7, note: null }),
    ).rejects.toThrow(/matches/);
    expect(await product(db, "oil")).toMatchObject({ on_hand: 7, avg: 50 });
    const history = await movementHistory(db, "oil");
    expect(history.map((h) => [h.type, h.qty, h.reason])).toEqual([
      ["damaged", -1, "Bottle cracked"],
      ["adjust_count", -2, "Recount"],
      ["opening", 10, "Opening count"],
    ]);
  });
});

describe("restock list", () => {
  it("lists every active product at or below its level, using the shop default", async () => {
    const { db } = await fixture();
    await recordOpeningCount(db, ctx(), "primer", 30, 33); // above default 3
    await recordOpeningCount(db, ctx(), "oil", 10, 50); // at its own level 10
    const list = buildRestockList(await loadRestockCandidates(db));
    expect(list.items.map((i) => [i.name, i.onHand, i.level, i.packs])).toEqual([
      ["Cuticle Oil", 10, 10, 1],
      ["Rotary drill", 0, 0, 1],
    ]);
  });
});

describe("suppliers, expenses and the exchange rate", () => {
  it("saves a supplier", async () => {
    const { db } = await fixture();
    const id = await saveSupplier(
      db,
      ctx(),
      null,
      supplierFormSchema.parse({
        name: "BG Nails",
        country: "South Africa",
        contactName: "",
        phone: "+27 82 123 4567",
        notes: "",
      }),
    );
    await saveSupplier(
      db,
      ctx(),
      id,
      supplierFormSchema.parse({
        name: "BG Nails JHB",
        country: "South Africa",
        contactName: "Thandi",
        phone: "",
        notes: "",
      }),
    );
    expect(await listSuppliers(db)).toEqual([
      {
        id,
        name: "BG Nails JHB",
        country: "South Africa",
        contactName: "Thandi",
        phone: null,
        notes: null,
      },
    ]);
  });

  it("adds, edits and soft-deletes an expense", async () => {
    const { raw, db } = await fixture();
    const form = expenseFormSchema.parse({
      spentOn: "2026-12-13",
      category: "transport",
      amountUsd: "2",
      method: "",
      note: "Kombi to Avondale",
    });
    const id = await saveExpense(db, ctx(), null, form);
    await saveExpense(db, ctx(), id, { ...form, amountUsd: 300 });
    expect((await listExpenses(db)).map((e) => e.amountUsdCents)).toEqual([300]);
    await deleteExpense(db, ctx("2026-12-13T10:00:00.000Z"), id);
    expect(await listExpenses(db)).toEqual([]);
    expect(raw.prepare("select deleted_at from expenses").get()).toEqual({
      deleted_at: "2026-12-13T10:00:00.000Z",
    });
  });

  it("changes the default rate and keeps a history", async () => {
    const { db } = await fixture();
    await setDefaultRate(db, ctx(), 182_500, "2026-12-13", "Bank rate");
    expect(await loadDefaultRate(db)).toBe(182_500);
    expect(await rateHistory(db)).toMatchObject([
      { effectiveDate: "2026-12-13", zarPerUsdE4: 182_500, note: "Bank rate" },
    ]);
    await expect(setDefaultRate(db, ctx(), 0, "2026-12-13", null)).rejects.toThrow();
    // 23:30 UTC on the 13th is already the 14th in Harare (UTC+2).
    expect(todayInHarare(new Date("2026-12-13T23:30:00.000Z"))).toBe("2026-12-14");
  });
});
