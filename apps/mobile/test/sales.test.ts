import { describe, expect, it } from "vitest";
import type { Db } from "../lib/db/port";
import type { WriteContext } from "../lib/db/writeLocal";
import { completeSale, type SaleDraft } from "../lib/sales/completeSale";
import { listSales } from "../lib/sales/listSales";
import { loadBusiness, loadSale, toReceiptData } from "../lib/sales/loadSale";
import { refundSale, voidSale } from "../lib/sales/voidAndRefund";
import { recordOpeningCount } from "../lib/stock/openingStock";
import { testDb } from "./sqlite";

const DEVICE = "device-phone";

let idSeq = 0;

function context(clock = "2026-12-13T10:00:00.000Z"): WriteContext {
  return {
    deviceId: DEVICE,
    now: clock,
    newId: () => `${clock}-${String(++idSeq).padStart(6, "0")}`,
  };
}

const sharedCols = `'2026-12-01T00:00:00.000Z', '2026-12-01T00:00:00.000Z', null, '${DEVICE}'`;

/** Settings at R18.00/$; brush $2.00 (2 for $3.00, list R6.00); gel $5.50 (list R45.00); file $1.00 (no cost). */
async function fixture() {
  const { raw, db } = await testDb();
  raw.exec(`
    insert into _device (id, receipt_prefix, next_receipt_seq, created_at)
      values ('${DEVICE}', 'P', 1, '2026-12-01T00:00:00.000Z');
    insert into settings (id, created_at, updated_at, deleted_at, device_id, business_name, tagline,
      receipt_footer, phone, default_zar_per_usd_e4, low_stock_default)
      values ('settings', ${sharedCols}, 'Sammy''s Boutique', 'Nail supplies, delivered.', 'Thank you!', null, 180000, 3);
    insert into products (id, created_at, updated_at, deleted_at, device_id, name, sell_price_usd_cents, list_cost_zar_cents, pack_size)
      values ('brush', ${sharedCols}, 'BG Acrylic Brush', 200, 600, 12),
             ('gel', ${sharedCols}, 'BG Shiny Top', 550, 4500, 12),
             ('file', ${sharedCols}, 'Strong File', 100, null, 1);
    insert into price_rules (id, created_at, updated_at, deleted_at, device_id, product_id, buy_qty, bundle_price_usd_cents)
      values ('rule-brush', ${sharedCols}, 'brush', 2, 300);
  `);
  return { raw, db };
}

const onHand = async (db: Db, productId: string) =>
  (
    await db.first<{ n: number }>(
      "select coalesce(sum(qty), 0) as n from stock_movements where product_id = $id",
      { $id: productId },
    )
  )?.n;

const BRUSH = {
  productId: "brush",
  name: "BG Acrylic Brush",
  unitPriceCents: 200,
  multiBuy: { id: "rule-brush", qty: 2, priceUsdCents: 300 },
};

/** The Phase 1 acceptance sale: 3 different items, EcoCash + cash with change. */
const threeItemSale: SaleDraft = {
  lines: [
    { ...BRUSH, qty: 3, lineDiscount: null }, // $6.00 − $1.00 multi-buy = $5.00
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
  locationNote: "Tari's salon, Avondale",
  // Total $12.50: EcoCash $10.00 + $5.00 cash note → $2.50 cash, $2.50 change
  tenders: [
    { method: "ecocash", amountCents: 1000, reference: "MP2612" },
    { method: "cash", amountCents: 500 },
  ],
};

describe("completeSale", () => {
  it("writes the sale, lines, payments and movements in one go", async () => {
    const { db } = await fixture();
    await recordOpeningCount(db, context("2026-12-12T08:00:00.000Z"), "brush", 10, 33);

    const done = await completeSale(db, context(), threeItemSale);
    expect(done).toMatchObject({ receiptNo: "P-0001", totalCents: 1250, changeCents: 250 });

    const sale = await loadSale(db, done.saleId);
    expect(sale).toMatchObject({
      status: "completed",
      subtotalCents: 1250,
      totalCents: 1250,
      locationNote: "Tari's salon, Avondale",
    });
    expect(
      sale?.lines.map((l) => [l.name, l.qty, l.multibuyDiscountCents, l.lineTotalCents]),
    ).toEqual([
      ["BG Acrylic Brush", 3, 100, 500],
      ["BG Shiny Top", 1, 0, 550],
      ["Strong File", 2, 0, 200],
    ]);
    expect(
      sale?.payments.map((p) => [p.method, p.amountCents, p.tenderedCents, p.changeCents]),
    ).toEqual([
      ["ecocash", 1000, null, null],
      ["cash", 250, 500, 250],
    ]);

    // Stock comes out of the ledger; nothing blocks the sale (ADR-007).
    expect(await onHand(db, "brush")).toBe(7);
    expect(await onHand(db, "gel")).toBe(-1);
    expect(await onHand(db, "file")).toBe(-2);
  });

  it("snapshots cost: average, else list estimate, else unknown", async () => {
    const { raw, db } = await fixture();
    await recordOpeningCount(db, context("2026-12-12T08:00:00.000Z"), "brush", 10, 33);
    const done = await completeSale(db, context(), threeItemSale);
    const lines = raw
      .prepare(
        "select product_id, unit_cost_usd_cents, cost_source, price_rule_id from sale_lines where sale_id = ? order by product_id",
      )
      .all(done.saleId);
    expect(lines).toEqual([
      {
        product_id: "brush",
        unit_cost_usd_cents: 33,
        cost_source: "average",
        price_rule_id: "rule-brush",
      },
      { product_id: "file", unit_cost_usd_cents: 0, cost_source: "unknown", price_rule_id: null },
      // R45.00 at 18.00 = $2.50
      {
        product_id: "gel",
        unit_cost_usd_cents: 250,
        cost_source: "list_estimate",
        price_rule_id: null,
      },
    ]);
  });

  it("keeps price and cost history when the product changes later (rule 3)", async () => {
    const { raw, db } = await fixture();
    const done = await completeSale(db, context(), threeItemSale);
    raw.exec(
      "update products set sell_price_usd_cents = 999, list_cost_zar_cents = 1 where id = 'gel'",
    );
    const gel = (await loadSale(db, done.saleId))?.lines.find((l) => l.productId === "gel");
    expect(gel).toMatchObject({ unitPriceCents: 550, unitCostCents: 250 });
  });

  it("numbers receipts per device and queues every row for sync", async () => {
    const { raw, db } = await fixture();
    const first = await completeSale(db, context("2026-12-13T10:00:00.000Z"), threeItemSale);
    const second = await completeSale(db, context("2026-12-13T10:05:00.000Z"), threeItemSale);
    expect([first.receiptNo, second.receiptNo]).toEqual(["P-0001", "P-0002"]);

    const outbox = raw
      .prepare('select "table", count(*) as n from _outbox group by "table" order by "table"')
      .all();
    // Per sale: 1 header, 3 lines, 3 movements, 2 payments.
    expect(outbox).toEqual([
      { table: "payments", n: 4 },
      { table: "sale_lines", n: 6 },
      { table: "sales", n: 2 },
      { table: "stock_movements", n: 6 },
    ]);
    expect((await listSales(db)).map((s) => s.receiptNo)).toEqual(["P-0002", "P-0001"]);
  });

  it("writes nothing when payment does not cover the total", async () => {
    const { raw, db } = await fixture();
    await expect(
      completeSale(db, context(), {
        ...threeItemSale,
        tenders: [{ method: "cash", amountCents: 100 }],
      }),
    ).rejects.toThrow(/does not match/);
    expect(raw.prepare("select count(*) as n from sales").get()).toEqual({ n: 0 });
    expect(raw.prepare("select next_receipt_seq from _device").get()).toEqual({
      next_receipt_seq: 1,
    });
  });

  it("rolls back everything if a write fails halfway", async () => {
    const { raw, db } = await fixture();
    const broken = {
      ...threeItemSale,
      lines: [
        ...threeItemSale.lines,
        { ...threeItemSale.lines[1]!, name: null as unknown as string },
      ],
      tenders: [{ method: "cash" as const, amountCents: 5000 }],
    };
    await expect(completeSale(db, context(), broken)).rejects.toThrow();
    for (const table of ["sales", "sale_lines", "payments", "stock_movements", "_outbox"]) {
      expect(raw.prepare(`select count(*) as n from ${table}`).get()).toEqual({ n: 0 });
    }
    expect(raw.prepare("select next_receipt_seq from _device").get()).toEqual({
      next_receipt_seq: 1,
    });
  });
});

describe("voidSale", () => {
  it("restores stock, reverses each payment and marks the sale voided", async () => {
    const { db } = await fixture();
    const done = await completeSale(db, context(), threeItemSale);
    await voidSale(db, context("2026-12-13T10:30:00.000Z"), done.saleId, "Rang up the wrong salon");

    for (const product of ["brush", "gel", "file"]) expect(await onHand(db, product)).toBe(0);
    const sale = await loadSale(db, done.saleId);
    expect(sale?.status).toBe("voided");
    expect(sale?.voidReason).toBe("Rang up the wrong salon");
    const refunds = sale?.payments.filter((p) => p.kind === "refund");
    expect(refunds?.map((p) => [p.method, p.amountCents])).toEqual([
      ["ecocash", -1000],
      ["cash", -250],
    ]);
    expect(sale?.payments.reduce((s, p) => s + p.amountCents, 0)).toBe(0);
  });

  it("needs a reason and only voids once", async () => {
    const { db } = await fixture();
    const done = await completeSale(db, context(), threeItemSale);
    await expect(voidSale(db, context(), done.saleId, " ")).rejects.toThrow(/why/);
    await voidSale(db, context(), done.saleId, "Duplicate");
    await expect(voidSale(db, context(), done.saleId, "Again")).rejects.toThrow(/already voided/);
  });
});

describe("refundSale", () => {
  it("refunding 1 of 3 lines restores that line's stock and records a negative payment", async () => {
    const { db } = await fixture();
    const done = await completeSale(db, context(), threeItemSale);
    const sale = (await loadSale(db, done.saleId))!;
    const gelLine = sale.lines.find((l) => l.productId === "gel")!;

    const result = await refundSale(db, context("2026-12-13T11:00:00.000Z"), {
      saleId: done.saleId,
      lines: [{ saleLineId: gelLine.id, qty: 1 }],
      reason: "Wrong shade",
      restock: true,
      method: "ecocash",
    });
    expect(result.amountCents).toBe(550);

    expect(await onHand(db, "gel")).toBe(0);
    expect(await onHand(db, "brush")).toBe(-3);
    const after = (await loadSale(db, done.saleId))!;
    expect(after.status).toBe("partially_refunded");
    expect(after.lines.find((l) => l.id === gelLine.id)?.refundedQty).toBe(1);
    expect(after.payments.at(-1)).toMatchObject({
      method: "ecocash",
      amountCents: -550,
      kind: "refund",
    });
  });

  it("refunds in pieces that add up to what was paid, then marks it refunded", async () => {
    const { db } = await fixture();
    const done = await completeSale(db, context(), threeItemSale);
    const sale = (await loadSale(db, done.saleId))!;
    const brush = sale.lines.find((l) => l.productId === "brush")!; // 3 for $5.00

    const amounts: number[] = [];
    for (let i = 0; i < 3; i += 1) {
      const r = await refundSale(db, context(`2026-12-13T12:0${i}:00.000Z`), {
        saleId: done.saleId,
        lines: [{ saleLineId: brush.id, qty: 1 }],
        reason: "Bristles split",
        restock: false,
        method: "cash",
      });
      amounts.push(r.amountCents);
    }
    expect(amounts).toEqual([167, 166, 167]);
    // Not resaleable: stock stays out.
    expect(await onHand(db, "brush")).toBe(-3);

    const rest = (await loadSale(db, done.saleId))!.lines
      .filter((l) => l.productId !== "brush")
      .map((l) => ({ saleLineId: l.id, qty: l.qty }));
    await refundSale(db, context("2026-12-13T13:00:00.000Z"), {
      saleId: done.saleId,
      lines: rest,
      reason: "Changed her mind",
      restock: true,
      method: "cash",
    });
    const final = (await loadSale(db, done.saleId))!;
    expect(final.status).toBe("refunded");
    expect(final.payments.reduce((s, p) => s + p.amountCents, 0)).toBe(0);
    await expect(
      refundSale(db, context(), {
        saleId: done.saleId,
        lines: [{ saleLineId: brush.id, qty: 1 }],
        reason: "Again",
        restock: true,
        method: "cash",
      }),
    ).rejects.toThrow(/Nothing left/);
  });

  it("a refunded sale can no longer be voided", async () => {
    const { db } = await fixture();
    const done = await completeSale(db, context(), threeItemSale);
    const line = (await loadSale(db, done.saleId))!.lines[0]!;
    await refundSale(db, context(), {
      saleId: done.saleId,
      lines: [{ saleLineId: line.id, qty: 1 }],
      reason: "Faulty",
      restock: false,
      method: "cash",
    });
    await expect(voidSale(db, context(), done.saleId, "Oops")).rejects.toThrow(/refunds/);
  });
});

describe("receipt data", () => {
  it("builds the receipt from what was stored", async () => {
    const { db } = await fixture();
    const done = await completeSale(db, context(), {
      ...threeItemSale,
      cartDiscount: { kind: "amount", amountCents: 50 },
      tenders: [{ method: "cash", amountCents: 2000 }],
    });
    const receipt = toReceiptData((await loadSale(db, done.saleId))!, await loadBusiness(db));
    expect(receipt).toMatchObject({
      receiptNo: "P-0001",
      subtotalCents: 1250,
      multibuyDiscountCents: 100,
      cartDiscountCents: 50,
      totalCents: 1200,
      business: { name: "Sammy's Boutique", footer: "Thank you!" },
    });
    expect(receipt.lines.map((l) => l.amountCents)).toEqual([500, 550, 200]);
    expect(receipt.payments).toEqual([
      { method: "cash", amountCents: 1200, tenderedCents: 2000, changeCents: 800 },
    ]);
  });
});
