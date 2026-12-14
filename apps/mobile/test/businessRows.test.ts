/**
 * The admin website builds reports from rows fetched from Supabase
 * (core reportInputFromRows); the phone builds them with SQL (loadReport). This
 * runs both on the same busy fortnight and expects identical answers, so the
 * website can never show Sammy a different number from her phone.
 */
import {
  type BusinessRows,
  buildReport,
  outstandingFromRows,
  reportInputFromRows,
  stockProductsFromRows,
} from "@sammys/core";
import { describe, expect, it } from "vitest";
import { cancelLayby, completeLayby, recordPayment } from "../lib/accounts/accounts";
import type { Db } from "../lib/db/port";
import type { WriteContext } from "../lib/db/writeLocal";
import { saveExpense } from "../lib/expenses/expenses";
import { loadOutstanding, loadReport, loadStockProducts } from "../lib/reports/loadReport";
import { completeSale, type SaleDraft } from "../lib/sales/completeSale";
import { refundSale, voidSale } from "../lib/sales/voidAndRefund";
import { adjustStock } from "../lib/stock/adjust";
import { recordOpeningCount } from "../lib/stock/openingStock";
import { testDb } from "./sqlite";

let idSeq = 0;
const ctx = (now: string): WriteContext => ({
  deviceId: "phone",
  now,
  newId: () => `id-${String(++idSeq).padStart(6, "0")}`,
});
const sharedCols = `'2026-12-01T00:00:00.000Z', '2026-12-01T00:00:00.000Z', null, 'phone'`;

const draft = (kind: SaleDraft["kind"], qty: number, paid: number): SaleDraft => ({
  kind,
  lines: [
    {
      productId: "brush",
      name: "BG Acrylic Brush",
      qty,
      unitPriceCents: 200,
      multiBuy: null,
      lineDiscount: null,
    },
  ],
  cartDiscount: null,
  customerId: kind === "sale" ? null : "rudo",
  locationNote: null,
  dueDate: kind === "sale" ? null : "2026-12-31",
  tenders: paid > 0 ? [{ method: "cash", amountCents: paid }] : [],
});

async function busyFortnight(): Promise<Db> {
  const { raw, db } = await testDb();
  raw.exec(`
    insert into _device (id, receipt_prefix, next_receipt_seq, created_at)
      values ('phone', 'P', 1, '2026-12-01T00:00:00.000Z');
    insert into settings (id, created_at, updated_at, deleted_at, device_id, business_name, tagline,
      default_zar_per_usd_e4, low_stock_default)
      values ('settings', ${sharedCols}, 'Sammy''s Boutique', '', 180000, 3);
    insert into categories (id, created_at, updated_at, deleted_at, device_id, key, name)
      values ('brushes', ${sharedCols}, 'brushes', 'Brushes');
    insert into products (id, created_at, updated_at, deleted_at, device_id, name, category_id,
      sell_price_usd_cents, pack_size)
      values ('brush', ${sharedCols}, 'BG Acrylic Brush', 'brushes', 200, 1),
             ('idle', ${sharedCols}, 'Never Sold', null, 500, 1);
    insert into customers (id, created_at, updated_at, deleted_at, device_id, name)
      values ('rudo', ${sharedCols}, 'Rudo');
  `);
  await recordOpeningCount(db, ctx("2026-11-30T08:00:00.000Z"), "brush", 40, 33);
  await recordOpeningCount(db, ctx("2026-11-30T08:01:00.000Z"), "idle", 5, 120);

  await completeSale(db, ctx("2026-12-02T09:00:00.000Z"), draft("sale", 2, 400));
  const refunded = await completeSale(db, ctx("2026-12-03T09:00:00.000Z"), draft("sale", 3, 600));
  const voided = await completeSale(db, ctx("2026-12-03T10:00:00.000Z"), draft("sale", 1, 200));
  await voidSale(db, ctx("2026-12-03T10:05:00.000Z"), voided.saleId, "Rung up twice");
  const credit = await completeSale(db, ctx("2026-12-04T09:00:00.000Z"), draft("credit", 2, 100));
  await recordPayment(db, ctx("2026-12-06T09:00:00.000Z"), credit.saleId, [
    { method: "ecocash", amountCents: 150, reference: null },
  ]);
  const handedOver = await completeSale(
    db,
    ctx("2026-12-04T11:00:00.000Z"),
    draft("layby", 3, 200),
  );
  await recordPayment(db, ctx("2026-12-07T09:00:00.000Z"), handedOver.saleId, [
    { method: "cash", amountCents: 400, reference: null },
  ]);
  await completeLayby(db, ctx("2026-12-09T09:00:00.000Z"), handedOver.saleId);
  const cancelled = await completeSale(db, ctx("2026-12-05T09:00:00.000Z"), draft("layby", 2, 300));
  await cancelLayby(db, ctx("2026-12-08T09:00:00.000Z"), cancelled.saleId, {
    reason: "Changed her mind",
    refundCents: 100,
    method: "cash",
  });
  await completeSale(db, ctx("2026-12-10T09:00:00.000Z"), draft("layby", 1, 50)); // still open

  const line = await db.first<{ id: string }>("select id from sale_lines where sale_id = $id", {
    $id: refunded.saleId,
  });
  await refundSale(db, ctx("2026-12-11T09:00:00.000Z"), {
    saleId: refunded.saleId,
    lines: [{ saleLineId: line!.id, qty: 1 }],
    reason: "Wrong colour",
    restock: true,
    method: "cash",
  });
  await adjustStock(db, ctx("2026-12-12T09:00:00.000Z"), {
    productId: "brush",
    kind: "damaged",
    entered: 1,
    note: null,
  });
  await saveExpense(db, ctx("2026-12-12T10:00:00.000Z"), null, {
    spentOn: "2026-12-12",
    category: "transport",
    amountUsd: 350,
    method: null,
    note: null,
  });
  return db;
}

async function rowsOf(db: Db): Promise<BusinessRows> {
  const all = <T>(table: string) => db.all<T>(`select * from ${table}`);
  return {
    sales: await all("sales"),
    saleLines: await all("sale_lines"),
    payments: await all("payments"),
    refunds: await all("refunds"),
    refundLines: await all("refund_lines"),
    expenses: await all("expenses"),
    movements: await all("stock_movements"),
    products: await all("products"),
    categories: await all("categories"),
    customers: await all("customers"),
  };
}

describe("the website's reports match the phone's", () => {
  const periods = [
    { from: "2026-12-01", to: "2026-12-14" },
    { from: "2026-12-03", to: "2026-12-03" },
    { from: "2026-12-08", to: "2026-12-09" },
    { from: "2026-12-11", to: "2026-12-12" },
  ];

  it.each(periods)("for $from to $to", async (period) => {
    const db = await busyFortnight();
    const rows = await rowsOf(db);
    const phone = await loadReport(db, period);
    const website = buildReport(reportInputFromRows(rows, period), period);
    expect(website).toEqual(phone);
    // Every period has something in it, so the match is not two empty reports.
    expect(phone).not.toEqual(
      buildReport(
        reportInputFromRows(
          { ...rows, sales: [], payments: [], refunds: [], expenses: [], movements: [] },
          period,
        ),
        period,
      ),
    );
  });

  it("for what customers owe", async () => {
    const db = await busyFortnight();
    expect(outstandingFromRows(await rowsOf(db))).toEqual(await loadOutstanding(db));
  });

  it("for stock and slow movers", async () => {
    const db = await busyFortnight();
    const byId = <T extends { productId: string }>(xs: T[]) =>
      [...xs].sort((a, b) => a.productId.localeCompare(b.productId));
    expect(byId(stockProductsFromRows(await rowsOf(db)))).toEqual(
      byId(await loadStockProducts(db)),
    );
  });
});
