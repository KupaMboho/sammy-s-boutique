import { describe, expect, it } from "vitest";
import {
  cancelLayby,
  completeLayby,
  listAccounts,
  recordCustomerPayment,
  recordPayment,
} from "../lib/accounts/accounts";
import type { Db } from "../lib/db/port";
import type { WriteContext } from "../lib/db/writeLocal";
import { loadOutstanding, loadReport } from "../lib/reports/loadReport";
import { completeSale, type SaleDraft } from "../lib/sales/completeSale";
import { loadSale, saleBalance } from "../lib/sales/loadSale";
import { refundSale } from "../lib/sales/voidAndRefund";
import { recordOpeningCount } from "../lib/stock/openingStock";
import { onHandSql, reservedSql } from "../lib/stock/sql";
import { testDb } from "./sqlite";

const DEVICE = "device-phone";
let idSeq = 0;
const ctx = (now: string): WriteContext => ({
  deviceId: DEVICE,
  now,
  newId: () => `id-${String(++idSeq).padStart(6, "0")}`,
});
const sharedCols = `'2026-12-01T00:00:00.000Z', '2026-12-01T00:00:00.000Z', null, '${DEVICE}'`;

/** Brushes at $2.00, 10 counted at 33c. Rudo is a customer. */
async function shop() {
  const { raw, db } = await testDb();
  raw.exec(`
    insert into _device (id, receipt_prefix, next_receipt_seq, created_at)
      values ('${DEVICE}', 'P', 1, '2026-12-01T00:00:00.000Z');
    insert into settings (id, created_at, updated_at, deleted_at, device_id, business_name, tagline,
      default_zar_per_usd_e4, low_stock_default)
      values ('settings', ${sharedCols}, 'Sammy''s Boutique', '', 180000, 3);
    insert into products (id, created_at, updated_at, deleted_at, device_id, name, sell_price_usd_cents,
      list_cost_zar_cents, pack_size)
      values ('brush', ${sharedCols}, 'BG Acrylic Brush', 200, 600, 12);
    insert into customers (id, created_at, updated_at, deleted_at, device_id, name, phone)
      values ('rudo', ${sharedCols}, 'Rudo', '0771234567');
  `);
  await recordOpeningCount(db, ctx("2026-11-30T08:00:00.000Z"), "brush", 10, 33);
  return { raw, db };
}

const draft = (
  kind: SaleDraft["kind"],
  qty: number,
  tenders: SaleDraft["tenders"],
  customerId: string | null = "rudo",
): SaleDraft => ({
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
  customerId,
  locationNote: null,
  dueDate: kind === "sale" ? null : "2026-12-31",
  tenders,
});

const stock = (db: Db) =>
  db.first<{ on_hand: number; reserved: number }>(
    `select ${onHandSql("'brush'")} as on_hand, ${reservedSql("'brush'")} as reserved`,
  );

const day = (d: string) => ({ from: d, to: d });

describe("lay-by", () => {
  it("PLAN acceptance: reduces available stock, not on hand; completing makes a sale with the right profit", async () => {
    const { db } = await shop();
    const lb = await completeSale(
      db,
      ctx("2026-12-01T10:00:00.000Z"),
      draft("layby", 3, [{ method: "cash", amountCents: 200 }]),
    );
    expect(await stock(db)).toEqual({ on_hand: 10, reserved: 3 });
    const opened = await loadSale(db, lb.saleId);
    expect(opened).toMatchObject({ kind: "layby", status: "open", dueDate: "2026-12-31" });
    expect(opened?.payments.map((p) => [p.kind, p.method, p.amountCents])).toEqual([
      ["deposit", "cash", 200],
    ]);
    expect(saleBalance(opened!)).toBe(400);

    // Not a sale yet; the deposit is still cash taken.
    const dec1 = await loadReport(db, day("2026-12-01"));
    expect(dec1.salesCount).toBe(0);
    expect(dec1.revenueCents).toBe(0);
    expect(dec1.paymentMix).toEqual([{ method: "cash", amountCents: 200 }]);

    await expect(
      recordPayment(db, ctx("2026-12-05T10:00:00.000Z"), lb.saleId, [
        { method: "cash", amountCents: 401 },
      ]),
    ).rejects.toThrow("$0.01 more than what's owed ($4.00)");
    await expect(completeLayby(db, ctx("2026-12-05T10:00:00.000Z"), lb.saleId)).rejects.toThrow(
      "isn't paid in full",
    );

    await recordPayment(db, ctx("2026-12-05T10:00:00.000Z"), lb.saleId, [
      { method: "ecocash", amountCents: 400, reference: "MP9" },
    ]);
    await completeLayby(db, ctx("2026-12-10T10:00:00.000Z"), lb.saleId);
    expect(await stock(db)).toEqual({ on_hand: 7, reserved: 0 });
    expect(await loadSale(db, lb.saleId)).toMatchObject({
      status: "completed",
      closedAt: "2026-12-10T10:00:00.000Z",
    });

    // Counts on the day it was handed over: $6.00, cost 3 × 33c.
    const dec10 = await loadReport(db, day("2026-12-10"));
    expect(dec10).toMatchObject({
      salesCount: 1,
      revenueCents: 600,
      cogsCents: 99,
      grossProfitCents: 501,
    });
    expect((await loadReport(db, day("2026-12-01"))).salesCount).toBe(0);
    expect((await listAccounts(db, { openOnly: true })).length).toBe(0);
  });

  it("cancel puts the goods back and keeps what Sammy decides", async () => {
    const { db } = await shop();
    const lb = await completeSale(
      db,
      ctx("2026-12-01T10:00:00.000Z"),
      draft("layby", 3, [{ method: "cash", amountCents: 300 }]),
    );
    await expect(
      cancelLayby(db, ctx("2026-12-08T10:00:00.000Z"), lb.saleId, {
        reason: "Changed her mind",
        refundCents: 301,
        method: "cash",
      }),
    ).rejects.toThrow("only paid $3.00");

    const result = await cancelLayby(db, ctx("2026-12-08T10:00:00.000Z"), lb.saleId, {
      reason: "Changed her mind",
      refundCents: 100,
      method: "cash",
    });
    expect(result).toEqual({ refundCents: 100, keptCents: 200 });
    expect(await stock(db)).toEqual({ on_hand: 10, reserved: 0 });
    expect(await loadSale(db, lb.saleId)).toMatchObject({
      status: "cancelled",
      voidReason: "Changed her mind",
    });

    const dec8 = await loadReport(db, day("2026-12-08"));
    expect(dec8).toMatchObject({ salesCount: 0, keptDepositsCents: 200, revenueCents: 200 });
    expect(dec8.paymentMix).toEqual([{ method: "cash", amountCents: -100 }]);
    expect(await listAccounts(db, { openOnly: true })).toEqual([]);
  });

  it("needs a customer", async () => {
    const { db } = await shop();
    await expect(
      completeSale(db, ctx("2026-12-01T10:00:00.000Z"), draft("layby", 1, [], null)),
    ).rejects.toThrow("Choose who the lay-by is for");
  });
});

describe("credit", () => {
  it("goods leave now; a return comes off what's owed; the owed list adds up", async () => {
    const { raw, db } = await shop();
    const first = await completeSale(
      db,
      ctx("2026-12-02T10:00:00.000Z"),
      draft("credit", 3, [{ method: "cash", amountCents: 100 }]),
    );
    expect(await stock(db)).toEqual({ on_hand: 7, reserved: 0 });
    expect(await loadSale(db, first.saleId)).toMatchObject({ kind: "credit", status: "completed" });
    expect((await loadReport(db, day("2026-12-02"))).revenueCents).toBe(600);

    // Return 1 brush ($2.00): she owes $5.00, so nothing is paid out.
    const lineId = (await loadSale(db, first.saleId))!.lines[0]!.id;
    const refund = await refundSale(db, ctx("2026-12-03T09:00:00.000Z"), {
      saleId: first.saleId,
      lines: [{ saleLineId: lineId, qty: 1 }],
      reason: "Bristles split",
      restock: false,
      method: "cash",
    });
    expect(refund).toMatchObject({ amountCents: 200, paidOutCents: 0 });
    expect(raw.prepare("select count(*) as n from payments where kind = 'refund'").get()).toEqual({
      n: 0,
    });
    expect(saleBalance((await loadSale(db, first.saleId))!)).toBe(300);

    const second = await completeSale(db, ctx("2026-12-03T10:00:00.000Z"), draft("credit", 1, []));
    const open = await listAccounts(db, { openOnly: true });
    expect(open.map((a) => [a.receiptNo, a.balanceCents])).toEqual([
      ["P-0001", 300],
      ["P-0002", 200],
    ]);
    const owed = await loadOutstanding(db);
    expect(owed).toEqual({ creditCents: 500, laybyCents: 0 });
    expect(open.reduce((s, a) => s + a.balanceCents, 0)).toBe(owed.creditCents + owed.laybyCents);

    // One payment from Rudo pays the oldest first.
    await expect(
      recordCustomerPayment(db, ctx("2026-12-04T10:00:00.000Z"), "rudo", {
        method: "ecocash",
        amountCents: 501,
      }),
    ).rejects.toThrow("more than they owe ($5.00)");
    const applied = await recordCustomerPayment(db, ctx("2026-12-04T10:00:00.000Z"), "rudo", {
      method: "ecocash",
      amountCents: 400,
    });
    expect(applied).toEqual([
      { saleId: first.saleId, amountCents: 300 },
      { saleId: second.saleId, amountCents: 100 },
    ]);
    expect(await loadOutstanding(db)).toEqual({ creditCents: 100, laybyCents: 0 });
    expect((await listAccounts(db, { openOnly: true })).map((a) => a.receiptNo)).toEqual([
      "P-0002",
    ]);
  });

  it("an ordinary paid sale still pays the whole refund out", async () => {
    const { db } = await shop();
    const s = await completeSale(
      db,
      ctx("2026-12-02T10:00:00.000Z"),
      draft("sale", 1, [{ method: "cash", amountCents: 200 }], null),
    );
    const lineId = (await loadSale(db, s.saleId))!.lines[0]!.id;
    const refund = await refundSale(db, ctx("2026-12-02T11:00:00.000Z"), {
      saleId: s.saleId,
      lines: [{ saleLineId: lineId, qty: 1 }],
      reason: "Wrong one",
      restock: true,
      method: "cash",
    });
    expect(refund).toMatchObject({ amountCents: 200, paidOutCents: 200 });
  });
});
