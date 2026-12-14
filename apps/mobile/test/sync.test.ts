/**
 * Two devices, one backup (PLAN.md §4 "Tests (Phase 5)").
 *
 * Each device is a real migrated SQLite database running the real sale, void and
 * refund code. The server is an in-memory stand-in that applies the same conflict
 * rules as supabase/migrations (insert-only ledgers, last write wins, status only
 * moves forward) and the same row conversions as the real client. The device side
 * (sqliteLocalStore) and the engine are the real ones.
 */

import {
  type PushOutcome,
  type QueuedMutation,
  type RemoteClient,
  type SyncTable,
  TABLE_CONFLICT_RULE,
  decodeCursor,
  encodeCursor,
  fromRemoteRow,
  runSyncCycle,
  toRemotePayload,
} from "@sammys/sync";
import { describe, expect, it } from "vitest";
import type { Db } from "../lib/db/port";
import { type WriteContext, insertRow, shared, updateRow } from "../lib/db/writeLocal";
import { loadReport } from "../lib/reports/loadReport";
import { completeSale, type SaleDraft } from "../lib/sales/completeSale";
import { refundSale, voidSale } from "../lib/sales/voidAndRefund";
import { recordOpeningCount } from "../lib/stock/openingStock";
import { onHandSql } from "../lib/stock/sql";
import { sqliteLocalStore } from "../lib/sync/localStore";
import { testDb } from "./sqlite";

// --- The server ------------------------------------------------------------------

type Row = Record<string, unknown>;

const RANK: Record<string, number> = {
  open: 0,
  completed: 1,
  partially_refunded: 2,
  refunded: 3,
  voided: 3,
  cancelled: 3,
  draft: 0,
  received: 1,
};

class FakeServer {
  readonly tables = new Map<string, Map<string, Row>>();
  private clock = 0;
  pushRequests = 0;

  private table(name: string) {
    let t = this.tables.get(name);
    if (!t) this.tables.set(name, (t = new Map()));
    return t;
  }

  private stamp() {
    this.clock += 1;
    return `s${String(this.clock).padStart(8, "0")}`;
  }

  push(mutations: readonly QueuedMutation[]): PushOutcome[] {
    this.pushRequests += 1;
    return mutations.map((m) => {
      const table = this.table(m.table);
      const payload = toRemotePayload(m.table, m.payload);
      const id = String(payload.id);
      const existing = table.get(id);
      if (m.op === "insert") {
        if (!existing) table.set(id, { ...payload, server_updated_at: this.stamp() });
        return { ok: true };
      }
      if (!existing) return { ok: false, error: "This row is not on the server yet" };
      const rule = TABLE_CONFLICT_RULE[m.table];
      if (rule === "insert_only") return { ok: false, error: `${m.table} rows are never changed` };
      const incoming = { ...existing, ...payload };
      const stale = String(incoming.updated_at) < String(existing.updated_at);
      let keepOld = stale;
      if (rule === "forward_status_only") {
        const oldRank = RANK[String(existing.status)]!;
        const newRank = RANK[String(incoming.status)]!;
        keepOld = newRank < oldRank || (newRank === oldRank && stale);
      }
      table.set(id, { ...(keepOld ? existing : incoming), server_updated_at: this.stamp() });
      return { ok: true };
    });
  }

  pull(tableName: string, watermark: string | null, pageSize: number) {
    const cursor = decodeCursor(watermark);
    const rows = [...this.table(tableName).values()]
      .filter((r) => {
        if (!cursor) return true;
        const s = String(r.server_updated_at);
        return s > cursor.stamp || (s === cursor.stamp && String(r.id) > cursor.id);
      })
      .sort((a, b) => String(a.server_updated_at).localeCompare(String(b.server_updated_at)))
      .slice(0, pageSize);
    return rows;
  }

  count(table: string) {
    return this.table(table).size;
  }
}

function remoteFor(server: FakeServer, link: { online: boolean }, pageSize = 50): RemoteClient {
  return {
    isOnline: async () => link.online,
    push: async (mutations) => server.push(mutations),
    pull: async (table, watermark) => {
      const rows = server.pull(table, watermark, pageSize);
      const last = rows[rows.length - 1];
      return {
        table,
        rows: rows.map((r) => fromRemoteRow(table as SyncTable, r)),
        nextWatermark: last
          ? encodeCursor({ stamp: String(last.server_updated_at), id: String(last.id) })
          : null,
        hasMore: rows.length === pageSize,
      };
    },
  };
}

// --- The devices ------------------------------------------------------------------

let clockMs = Date.parse("2026-12-14T06:00:00.000Z");
let idSeq = 0;

interface Device {
  readonly db: Db;
  readonly id: string;
  readonly link: { online: boolean };
  ctx(): WriteContext;
  sync(server: FakeServer): ReturnType<typeof runSyncCycle>;
}

/** Every write gets a later clock reading than the last, across both devices. */
function nextNow() {
  clockMs += 1000;
  return new Date(clockMs).toISOString();
}

async function device(id: string, prefix: string, seedShop: boolean): Promise<Device> {
  const { raw, db } = await testDb();
  raw.exec(`insert into _device (id, receipt_prefix, next_receipt_seq, created_at)
            values ('${id}', '${prefix}', 1, '2026-12-01T00:00:00.000Z')`);
  const ctx = (): WriteContext => ({
    deviceId: id,
    now: nextNow(),
    newId: () => `${id}-${String(++idSeq).padStart(6, "0")}`,
  });
  if (seedShop) {
    // What importSeedIfNeeded does on every device: the same fixed ids everywhere.
    const c = { ...ctx(), now: "2026-12-01T00:00:00.000Z" };
    await db.transaction(async () => {
      await insertRow(db, c, "settings", {
        id: "settings",
        ...shared(c),
        business_name: "Sammy's Boutique",
        tagline: "",
        default_zar_per_usd_e4: 180000,
        low_stock_default: 3,
      });
      await insertRow(db, c, "products", {
        id: "brush",
        ...shared(c),
        name: "BG Acrylic Brush",
        sell_price_usd_cents: 200,
        pack_size: 1,
        is_active: 1,
        needs_review: 1,
      });
    });
  }
  const link = { online: true };
  return {
    db,
    id,
    link,
    ctx,
    sync: (server) =>
      runSyncCycle(remoteFor(server, link), sqliteLocalStore(db, { id, receiptPrefix: prefix }), {
        now: nextNow,
        random: () => 0.5,
      }),
  };
}

const sellBrushes = (qty: number): SaleDraft => ({
  kind: "sale",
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
  customerId: null,
  locationNote: null,
  dueDate: null,
  tenders: [{ method: "cash", amountCents: 200 * qty }],
});

const onHand = async (d: Device) =>
  (await d.db.first<{ n: number }>(`select ${onHandSql("'brush'")} as n`))!.n;

const count = async (d: Device, table: string) =>
  (await d.db.first<{ n: number }>(`select count(*) as n from ${table}`))!.n;

const brush = (d: Device) =>
  d.db.first<{ sell_price_usd_cents: number; avg_cost_usd_cents: number | null }>(
    "select sell_price_usd_cents, avg_cost_usd_cents from products where id = 'brush'",
  );

/** Phone and tablet, both seeded, phone has counted the brushes; both in step. */
async function inStep(counted = 1) {
  const server = new FakeServer();
  const phone = await device("phone", "P", true);
  const tablet = await device("tablet", "T", true);
  await recordOpeningCount(phone.db, phone.ctx(), "brush", counted, 33);
  await phone.sync(server);
  await tablet.sync(server);
  return { server, phone, tablet };
}

// --- The scenarios ----------------------------------------------------------------

describe("two devices, one backup", () => {
  it("merges the seeded catalogue instead of duplicating it", async () => {
    const { server, phone, tablet } = await inStep();
    expect(server.count("products")).toBe(1);
    expect(server.count("settings")).toBe(1);
    expect(await count(phone, "products")).toBe(1);
    expect(await count(tablet, "products")).toBe(1);
    // The tablet learnt the phone's count, and worked out the average itself.
    expect(await onHand(tablet)).toBe(1);
    expect((await brush(tablet))?.avg_cost_usd_cents).toBe(33);
  });

  it("PLAN acceptance: both sell the last unit offline, sync, and both show the same stock, oversold", async () => {
    const { server, phone, tablet } = await inStep();
    phone.link.online = false;
    tablet.link.online = false;

    await completeSale(phone.db, phone.ctx(), sellBrushes(1));
    await completeSale(tablet.db, tablet.ctx(), sellBrushes(1));
    expect(await onHand(phone)).toBe(0);
    expect(await onHand(tablet)).toBe(0);

    phone.link.online = true;
    tablet.link.online = true;
    await phone.sync(server);
    await tablet.sync(server);
    await phone.sync(server);

    expect(await onHand(phone)).toBe(-1);
    expect(await onHand(tablet)).toBe(-1);
    expect(await count(phone, "sales")).toBe(2);
    expect(await count(tablet, "sales")).toBe(2);
    const receipts = await phone.db.all<{ receipt_no: string }>(
      "select receipt_no from sales order by receipt_no",
    );
    expect(receipts.map((r) => r.receipt_no)).toEqual(["P-0001", "T-0001"]);
    expect(await count(phone, "_outbox")).toBe(0);
    expect(await count(tablet, "_outbox")).toBe(0);
  });

  it("concurrent price edits: the later edit wins on both devices", async () => {
    const { server, phone, tablet } = await inStep();
    const early = phone.ctx();
    const late = tablet.ctx();
    await phone.db.transaction(() =>
      updateRow(phone.db, early, "products", "brush", { sell_price_usd_cents: 250 }),
    );
    await tablet.db.transaction(() =>
      updateRow(tablet.db, late, "products", "brush", { sell_price_usd_cents: 300 }),
    );

    // The later edit reaches the server first; the earlier one must not undo it.
    await tablet.sync(server);
    await phone.sync(server);
    await phone.sync(server);
    await tablet.sync(server);

    expect((await brush(phone))?.sell_price_usd_cents).toBe(300);
    expect((await brush(tablet))?.sell_price_usd_cents).toBe(300);
    // The phone's average cost cache is its own, never the other device's.
    expect((await brush(phone))?.avg_cost_usd_cents).toBe(33);
  });

  it("a void on one device is not undone by the other device coming back online", async () => {
    const { server, phone, tablet } = await inStep(5);
    const sale = await completeSale(phone.db, phone.ctx(), sellBrushes(2));
    await phone.sync(server);
    await tablet.sync(server);

    tablet.link.online = false;
    await voidSale(phone.db, phone.ctx(), sale.saleId, "Rung up twice");
    await phone.sync(server);

    // Offline, the tablet still sees a completed sale and refunds one brush.
    const line = await tablet.db.first<{ id: string }>(
      "select id from sale_lines where sale_id = $id",
      { $id: sale.saleId },
    );
    await refundSale(tablet.db, tablet.ctx(), {
      saleId: sale.saleId,
      lines: [{ saleLineId: line!.id, qty: 1 }],
      reason: "Changed her mind",
      restock: true,
      method: "cash",
    });

    tablet.link.online = true;
    await tablet.sync(server);
    await tablet.sync(server);
    await phone.sync(server);

    const status = (d: Device) =>
      d.db.first<{ status: string }>("select status from sales where id = $id", {
        $id: sale.saleId,
      });
    expect((await status(phone))?.status).toBe("voided");
    expect((await status(tablet))?.status).toBe("voided");
    // Nothing the tablet did was lost: its refund rows are on the server too.
    expect(server.count("refunds")).toBe(1);
    expect(await count(phone, "refunds")).toBe(1);
  });

  it("reinstall: an empty device signs in and gets every sale back, numbering after them", async () => {
    const { server, phone } = await inStep(20);
    for (let i = 0; i < 5; i++) await completeSale(phone.db, phone.ctx(), sellBrushes(1));
    await phone.sync(server);

    // Same phone, app reinstalled: a new device id, the same "P" prefix, seeded again.
    const reinstalled = await device("phone-2", "P", true);
    await reinstalled.sync(server);

    expect(await count(reinstalled, "sales")).toBe(5);
    expect(await count(reinstalled, "stock_movements")).toBe(await count(phone, "stock_movements"));
    expect(await onHand(reinstalled)).toBe(await onHand(phone));
    const window = { from: "2026-12-14", to: "2026-12-14" };
    const before = await loadReport(phone.db, window);
    const after = await loadReport(reinstalled.db, window);
    expect(after.revenueCents).toBe(before.revenueCents);
    expect(after.grossProfitCents).toBe(before.grossProfitCents);

    const next = await completeSale(reinstalled.db, reinstalled.ctx(), sellBrushes(1));
    expect(next.receiptNo).toBe("P-0006");
  });

  it("a 300-sale offline day goes up in a few requests and comes down complete", async () => {
    const { server, phone, tablet } = await inStep(400);
    phone.link.online = false;
    for (let i = 0; i < 300; i++) await completeSale(phone.db, phone.ctx(), sellBrushes(1));
    const queued = await count(phone, "_outbox");
    expect(queued).toBeGreaterThanOrEqual(1200);

    phone.link.online = true;
    server.pushRequests = 0;
    const status = await phone.sync(server);
    expect(status.pendingCount).toBe(0);
    expect(server.pushRequests).toBe(Math.ceil(queued / 100));

    // The tablet needs several pages per table; it keeps going until it has it all.
    await tablet.sync(server);
    expect(await count(tablet, "sales")).toBe(300);
    expect(await onHand(tablet)).toBe(await onHand(phone));
    expect(await onHand(tablet)).toBe(100);
  });

  it("never overwrites a change this device has not sent yet", async () => {
    const { server, phone, tablet } = await inStep();
    await phone.db.transaction(() =>
      updateRow(phone.db, phone.ctx(), "products", "brush", { sell_price_usd_cents: 250 }),
    );
    await phone.sync(server);

    tablet.link.online = true;
    // The tablet edits, then pulls before its push lands (push refused this time).
    await tablet.db.transaction(() =>
      updateRow(tablet.db, tablet.ctx(), "products", "brush", { sell_price_usd_cents: 300 }),
    );
    const store = sqliteLocalStore(tablet.db, { id: "tablet", receiptPrefix: "T" });
    const rows = server.pull("products", null, 50).map((r) => fromRemoteRow("products", r));
    await store.applyPulledRows("products", rows);
    expect((await brush(tablet))?.sell_price_usd_cents).toBe(300);
  });
});
