import { slowMovers } from "@sammys/core";
import { describe, expect, it } from "vitest";
import type { WriteContext } from "../lib/db/writeLocal";
import { loadCashUp, loadExpectedCash, recentCashUps, saveCashUp } from "../lib/reports/cashUp";
import { exportCsv, monthlyReportHtml } from "../lib/reports/exports";
import { loadReport, loadStockProducts } from "../lib/reports/loadReport";
import { completeSale, type SaleDraft } from "../lib/sales/completeSale";
import { loadSale } from "../lib/sales/loadSale";
import { refundSale, voidSale } from "../lib/sales/voidAndRefund";
import { adjustStock } from "../lib/stock/adjust";
import { recordOpeningCount } from "../lib/stock/openingStock";
import { testDb } from "./sqlite";

const DEVICE = "device-phone";
let idSeq = 0;
const ctx = (now: string): WriteContext => ({
  deviceId: DEVICE,
  now,
  newId: () => `id-${String(++idSeq).padStart(6, "0")}`,
});
const sharedCols = `'2026-12-01T00:00:00.000Z', '2026-12-01T00:00:00.000Z', null, '${DEVICE}'`;

const SALE: SaleDraft = {
  lines: [
    {
      productId: "brush",
      name: "BG Acrylic Brush",
      qty: 3,
      unitPriceCents: 200,
      multiBuy: { id: "rule-brush", qty: 2, priceUsdCents: 300 },
      lineDiscount: null,
    },
    {
      productId: "gel",
      name: "BG Shiny Top",
      qty: 1,
      unitPriceCents: 550,
      multiBuy: null,
      lineDiscount: null,
    },
    {
      productId: "file",
      name: "Strong File",
      qty: 2,
      unitPriceCents: 100,
      multiBuy: null,
      lineDiscount: null,
    },
  ],
  cartDiscount: null,
  customerId: null,
  locationNote: null,
  // $12.50: EcoCash $10.00 + $5.00 note → $2.50 cash kept
  tenders: [
    { method: "ecocash", amountCents: 1000, reference: null },
    { method: "cash", amountCents: 500 },
  ],
};

/**
 * One day (13 Dec, Harare): sale A kept, sale B voided, the gel from sale A
 * refunded into stock, a $2.00 expense and one brush damaged.
 *
 * Costs: brush 33c (opening count), gel 250c (list estimate R45 at 18.00), file 0 (unknown).
 */
async function day() {
  const { raw, db } = await testDb();
  raw.exec(`
    insert into _device (id, receipt_prefix, next_receipt_seq, created_at)
      values ('${DEVICE}', 'P', 1, '2026-12-01T00:00:00.000Z');
    insert into settings (id, created_at, updated_at, deleted_at, device_id, business_name, tagline,
      default_zar_per_usd_e4, low_stock_default)
      values ('settings', ${sharedCols}, 'Sammy''s Boutique', '', 180000, 3);
    insert into categories (id, created_at, updated_at, deleted_at, device_id, key, name, sort_order)
      values ('cat-tools', ${sharedCols}, 'tools', 'Tools', 1);
    insert into products (id, created_at, updated_at, deleted_at, device_id, name, category_id,
      sell_price_usd_cents, list_cost_zar_cents, pack_size)
      values ('brush', ${sharedCols}, 'BG Acrylic Brush', 'cat-tools', 200, 600, 12),
             ('gel', ${sharedCols}, 'BG Shiny Top', null, 550, 4500, 12),
             ('file', ${sharedCols}, 'Strong File', 'cat-tools', 100, null, 1);
    insert into price_rules (id, created_at, updated_at, deleted_at, device_id, product_id, buy_qty, bundle_price_usd_cents)
      values ('rule-brush', ${sharedCols}, 'brush', 2, 300);
    insert into expenses (id, created_at, updated_at, deleted_at, device_id, spent_on, category, amount_usd_cents)
      values ('exp-1', ${sharedCols}, '2026-12-13', 'transport', 200),
             ('exp-gone', '2026-12-01T00:00:00.000Z', '2026-12-01T00:00:00.000Z', '2026-12-02T00:00:00.000Z', '${DEVICE}', '2026-12-13', 'other', 999);
  `);
  await recordOpeningCount(db, ctx("2026-12-12T08:00:00.000Z"), "brush", 10, 33);
  const a = await completeSale(db, ctx("2026-12-13T10:00:00.000Z"), SALE);
  const b = await completeSale(db, ctx("2026-12-13T10:05:00.000Z"), SALE);
  await voidSale(db, ctx("2026-12-13T10:30:00.000Z"), b.saleId, "Rang it up twice");
  const gelLine = (await loadSale(db, a.saleId))?.lines.find((l) => l.productId === "gel");
  await refundSale(db, ctx("2026-12-13T11:00:00.000Z"), {
    saleId: a.saleId,
    lines: [{ saleLineId: gelLine!.id, qty: 1 }],
    reason: "Wrong shade",
    restock: true,
    method: "ecocash",
  });
  await adjustStock(db, ctx("2026-12-13T12:00:00.000Z"), {
    productId: "brush",
    kind: "damaged",
    entered: 1,
    note: null,
  });
  return { db, a, b };
}

const TODAY = { from: "2026-12-13", to: "2026-12-13" };

describe("loadReport against the real writers", () => {
  it("voids are excluded; refunds reduce revenue and cost of goods", async () => {
    const { db } = await day();
    const r = await loadReport(db, TODAY);
    expect(r.salesCount).toBe(1);
    expect(r.salesTotalCents).toBe(1250);
    expect(r.refundsCents).toBe(550);
    expect(r.revenueCents).toBe(700);
    // brush 3 × 33 + gel 250 + file 0 = 349; gel restocked → −250
    expect(r.cogsCents).toBe(99);
    expect(r.grossProfitCents).toBe(601);
    // 601 / 700 = 85.857% → 8586
    expect(r.marginBp).toBe(8586);
    expect(r.expensesCents).toBe(200); // the deleted expense is ignored
    expect(r.stockLossCents).toBe(33); // one brush at its 33c average
    expect(r.netProfitCents).toBe(368);
    expect(r.estimatedCostUnits).toBe(1);
    expect(r.unknownCostUnits).toBe(2);
  });

  it("payment mix nets the void and the refund", async () => {
    const { db } = await day();
    const r = await loadReport(db, TODAY);
    // EcoCash 10.00 + 10.00 − 10.00 (void) − 5.50 (refund); cash 2.50 + 2.50 − 2.50
    expect(r.paymentMix).toEqual([
      { method: "ecocash", amountCents: 450 },
      { method: "cash", amountCents: 250 },
    ]);
  });

  it("products and categories use the product's current category", async () => {
    const { db } = await day();
    const r = await loadReport(db, TODAY);
    expect(r.categories.map((c) => [c.categoryName, c.units, c.revenueCents])).toEqual([
      // brush 5.00 − 0.99 cost, file 2.00 − 0
      ["Tools", 5, 700],
      // gel sold 1, returned 1
      ["Other", 0, 0],
    ]);
  });

  it("the day before and after are empty", async () => {
    const { db } = await day();
    expect((await loadReport(db, { from: "2026-12-12", to: "2026-12-12" })).salesCount).toBe(0);
    expect((await loadReport(db, { from: "2026-12-14", to: "2026-12-14" })).salesCount).toBe(0);
  });
});

describe("slow movers", () => {
  it("last sale ignores the voided sale; only stock on hand is listed", async () => {
    const { db } = await day();
    const stock = await loadStockProducts(db);
    const brush = stock.find((p) => p.productId === "brush");
    // 10 − 3 − 3 + 3 (void) − 1 (damaged)
    expect(brush).toMatchObject({
      onHand: 6,
      avgCostCents: 33,
      lastSoldAt: "2026-12-13T10:00:00.000Z",
    });
    expect(slowMovers(stock, "2026-12-13", 30)).toEqual([]);
    expect(slowMovers(stock, "2027-01-12", 30).map((p) => [p.name, p.valueCents])).toEqual([
      ["BG Acrylic Brush", 198],
    ]);
  });
});

describe("cash-up", () => {
  it("expects cash kept, less voids; counting again updates the same day", async () => {
    const { db } = await day();
    // 2.50 (A) + 2.50 (B) − 2.50 (B voided)
    expect(await loadExpectedCash(db, "2026-12-13")).toBe(250);

    const first = await saveCashUp(db, ctx("2026-12-13T16:00:00.000Z"), {
      date: "2026-12-13",
      countedCents: 300,
      note: null,
    });
    expect(first).toMatchObject({ expectedCents: 250, countedCents: 300, varianceCents: 50 });

    await saveCashUp(db, ctx("2026-12-13T17:00:00.000Z"), {
      date: "2026-12-13",
      countedCents: 240,
      note: "  paid kombi  ",
    });
    expect(await loadCashUp(db, "2026-12-13")).toMatchObject({
      countedCents: 240,
      varianceCents: -10,
      note: "paid kombi",
    });
    expect(await recentCashUps(db)).toHaveLength(1);
  });

  it("rejects a negative count", async () => {
    const { db } = await day();
    await expect(
      saveCashUp(db, ctx("2026-12-13T16:00:00.000Z"), {
        date: "2026-12-13",
        countedCents: -1,
        note: null,
      }),
    ).rejects.toThrow();
  });
});

describe("exports", () => {
  it("sales CSV lists both sales with status and payments", async () => {
    const { db } = await day();
    const rows = (await exportCsv(db, "sales", TODAY)).trim().split("\r\n");
    expect(rows[0]).toBe(
      "receipt,date,status,customer,location,subtotal_usd,discount_usd,total_usd,refunded_usd,payments",
    );
    expect(rows[1]).toBe(
      "P-0001,2026-12-13 12:00,Part refunded,,,12.50,0.00,12.50,5.50,Cash 2.50; EcoCash 10.00",
    );
    expect(rows[2]).toContain("P-0002,2026-12-13 12:05,Voided");
  });

  it("items, stock and expenses", async () => {
    const { db } = await day();
    expect((await exportCsv(db, "lines", TODAY)).trim().split("\r\n")).toHaveLength(7);
    const stock = await exportCsv(db, "stock", TODAY);
    expect(stock).toContain("BG Acrylic Brush,,Tools,6,0.33,1.98,2.00,,no");
    const expenses = (await exportCsv(db, "expenses", TODAY)).trim().split("\r\n");
    expect(expenses).toEqual([
      "date,category,amount_usd,paid_with,note",
      "2026-12-13,Transport,2.00,,",
    ]);
  });

  it("the monthly report covers the calendar month", async () => {
    const { db } = await day();
    const { html, title } = await monthlyReportHtml(
      db,
      "2026-12-13",
      "2026-12-13",
      "2026-12-13T16:00:00.000Z",
    );
    expect(title).toBe("December 2026");
    expect(html).toContain("1 Dec – 31 Dec 2026");
    expect(html).toContain("$7.00"); // revenue
    expect(html).toContain("$3.68"); // net profit
  });
});
