import { createHash } from "node:crypto";
import { SEED_PRODUCTS_CSV, parseSeedCatalogue } from "@sammys/core";
import { describe, expect, it } from "vitest";
import { runMigrations } from "../lib/db/migrate";
import { MIGRATIONS } from "../lib/db/schema";
import { planSeedImport } from "../lib/seed/plan";
import { memoryDb } from "./sqlite";

/** Deterministic stand-in for uuid v5: same input, same id. */
const fakeSeedId = (kind: string, key: string) =>
  createHash("sha1").update(`${kind}:${key.toLowerCase()}`).digest("hex").slice(0, 32);

const ctx = (deviceId: string) => ({
  now: "2026-12-13T08:00:00.000Z",
  deviceId,
  seedId: fakeSeedId,
});

describe("planSeedImport", () => {
  const { products } = parseSeedCatalogue(SEED_PRODUCTS_CSV);

  it("plans settings, 8 categories, every product and the brush multi-buy rule", () => {
    const rows = planSeedImport(products, ctx("phone"));
    const count = (table: string) => rows.filter((r) => r.table === table).length;
    expect(count("settings")).toBe(1);
    expect(count("categories")).toBe(8);
    expect(count("products")).toBe(products.length);
    expect(count("price_rules")).toBe(1);
  });

  it("gives the phone and the tablet identical ids, so sync merges rather than duplicates", () => {
    const ids = (deviceId: string) => planSeedImport(products, ctx(deviceId)).map((r) => r.row.id);
    expect(ids("phone")).toEqual(ids("tablet"));
    expect(new Set(ids("phone")).size).toBe(ids("phone").length);
  });

  it("inserts into the real schema and every product is flagged for review", async () => {
    const { db, target } = memoryDb();
    await runMigrations(target, MIGRATIONS);
    for (const { table, row } of planSeedImport(products, ctx("phone"))) {
      const cols = Object.keys(row);
      db.prepare(
        `insert into "${table}" (${cols.join(", ")}) values (${cols.map(() => "?").join(", ")})`,
      ).run(...cols.map((c) => row[c] ?? null));
    }
    const summary = db
      .prepare(
        `select count(*) as total, sum(needs_review) as review,
                sum(case when sell_price_usd_cents is null then 1 else 0 end) as unpriced
         from products`,
      )
      .get() as { total: number; review: number; unpriced: number };
    expect(summary).toEqual({ total: 23, review: 23, unpriced: 5 });

    const brush = db
      .prepare(
        `select p.sell_price_usd_cents as price, r.buy_qty as qty, r.bundle_price_usd_cents as bundle, c.key as category
         from products p join price_rules r on r.product_id = p.id join categories c on c.id = p.category_id
         where p.name = 'BG Acrylic Brush'`,
      )
      .get();
    expect(brush).toEqual({ price: 200, qty: 2, bundle: 300, category: "files_brushes" });

    const unknownPack = db.prepare("select pack_size from products where name = 'Glass Cup'").get();
    expect(unknownPack).toEqual({ pack_size: 1 });
    db.close();
  });
});
