import { describe, expect, it } from "vitest";
import { MigrationError, runMigrations } from "../lib/db/migrate";
import { MIGRATIONS } from "../lib/db/schema";
import { memoryDb } from "./sqlite";

const SYNCED_TABLES = [
  "settings",
  "staff",
  "fx_rates",
  "categories",
  "products",
  "price_rules",
  "suppliers",
  "customers",
  "purchases",
  "purchase_lines",
  "sales",
  "sale_lines",
  "payments",
  "refunds",
  "refund_lines",
  "stock_movements",
  "expenses",
  "cash_ups",
];

function columns(db: ReturnType<typeof memoryDb>["db"], table: string): string[] {
  return (db.prepare(`PRAGMA table_info("${table}")`).all() as { name: string }[]).map(
    (c) => c.name,
  );
}

describe("local schema migrations", () => {
  it("applies cleanly to an empty database and sets user_version", async () => {
    const { db, target } = memoryDb();
    expect(await runMigrations(target, MIGRATIONS)).toEqual({ from: 0, to: MIGRATIONS.length });
    expect(await target.userVersion()).toBe(MIGRATIONS.length);
    db.close();
  });

  it("is a no-op the second time", async () => {
    const { db, target } = memoryDb();
    await runMigrations(target, MIGRATIONS);
    expect(await runMigrations(target, MIGRATIONS)).toEqual({
      from: MIGRATIONS.length,
      to: MIGRATIONS.length,
    });
    db.close();
  });

  it.each(SYNCED_TABLES)("%s carries the five shared columns (rule 6)", async (table) => {
    const { db, target } = memoryDb();
    await runMigrations(target, MIGRATIONS);
    expect(columns(db, table)).toEqual(
      expect.arrayContaining(["id", "created_at", "updated_at", "deleted_at", "device_id"]),
    );
    db.close();
  });

  it("stores no money as REAL (rule 1)", async () => {
    const { db, target } = memoryDb();
    await runMigrations(target, MIGRATIONS);
    for (const table of SYNCED_TABLES) {
      const info = db.prepare(`PRAGMA table_info("${table}")`).all() as {
        name: string;
        type: string;
      }[];
      for (const column of info) {
        expect(column.type.toLowerCase(), `${table}.${column.name}`).not.toMatch(
          /real|float|double|numeric/,
        );
      }
    }
    db.close();
  });

  it("rejects a zero-quantity stock movement", async () => {
    const { db, target } = memoryDb();
    await runMigrations(target, MIGRATIONS);
    const insert = (qty: number) =>
      db
        .prepare(
          `insert into stock_movements (id, created_at, updated_at, device_id, product_id, occurred_at, qty, type)
           values (?, 'x', 'x', 'd', 'p', 'x', ?, 'opening')`,
        )
        .run(`m${qty}`, qty);
    expect(() => insert(0)).toThrow();
    expect(() => insert(5)).not.toThrow();
    db.close();
  });

  it("rolls back a failing migration and reports its version", async () => {
    const { db, target } = memoryDb();
    const broken = [...MIGRATIONS, "create table oops (id text primary key); this is not sql;"];
    await expect(runMigrations(target, broken)).rejects.toBeInstanceOf(MigrationError);
    expect(await target.userVersion()).toBe(MIGRATIONS.length);
    expect(db.prepare("select name from sqlite_master where name = 'oops'").get()).toBeUndefined();
    db.close();
  });

  it("refuses a database from a newer build", async () => {
    const { db, target } = memoryDb();
    db.exec(`PRAGMA user_version = ${MIGRATIONS.length + 1}`);
    await expect(runMigrations(target, MIGRATIONS)).rejects.toThrow(/Install the latest version/);
    db.close();
  });
});

describe("v4: receipt numbers no longer unique on the device", () => {
  it("keeps every v3 sale, column for column, and then accepts a repeated number", async () => {
    const { db, target } = memoryDb();
    await runMigrations(target, MIGRATIONS.slice(0, 3));
    db.exec(`
      insert into sales (id, created_at, updated_at, deleted_at, device_id, receipt_no, sold_at,
        customer_id, kind, status, subtotal_cents, total_cents, due_date, closed_at)
      values ('s1', '2026-12-01T08:00:00.000Z', '2026-12-02T08:00:00.000Z', null, 'd1', 'P-0001',
        '2026-12-01T08:00:00.000Z', 'rudo', 'layby', 'completed', 600, 600, '2026-12-31',
        '2026-12-02T08:00:00.000Z');
    `);
    await runMigrations(target, MIGRATIONS);

    expect(db.prepare("select * from sales where id = 's1'").get()).toMatchObject({
      receipt_no: "P-0001",
      customer_id: "rudo",
      kind: "layby",
      status: "completed",
      total_cents: 600,
      due_date: "2026-12-31",
      closed_at: "2026-12-02T08:00:00.000Z",
    });
    db.exec(`
      insert into sales (id, created_at, updated_at, device_id, receipt_no, sold_at, status,
        subtotal_cents, total_cents)
      values ('s2', 'x', 'x', 'd2', 'P-0001', 'x', 'completed', 100, 100);
    `);
    expect(db.prepare("select count(*) as n from sales").get()).toEqual({ n: 2 });
    db.close();
  });
});
