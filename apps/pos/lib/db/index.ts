import * as SQLite from "expo-sqlite";
import { MIGRATIONS } from "./schema";

const DB_NAME = "ebc-pos.db";

let dbPromise: Promise<SQLite.SQLiteDatabase> | null = null;

/**
 * Opens (once) and migrates the local database. Migrations are tracked via
 * SQLite's own `PRAGMA user_version` — MIGRATIONS[0] brings a fresh device from 0
 * to 1, MIGRATIONS[1] from 1 to 2, and so on; a device already at version N only
 * runs what's beyond it, on every app start, cheaply.
 */
export async function getDb(): Promise<SQLite.SQLiteDatabase> {
  if (!dbPromise) {
    dbPromise = openAndMigrate().catch((error: unknown) => {
      // A failed open/migration used to stay cached as a rejected promise
      // forever — every later getDb() call re-threw the same stale error with
      // no way to retry short of restarting the app. Clearing it here means
      // the next call gets a fresh attempt instead (e.g. a transient
      // disk-full condition can recover on its own).
      dbPromise = null;
      throw error;
    });
  }
  return dbPromise;
}

async function openAndMigrate(): Promise<SQLite.SQLiteDatabase> {
  const db = await SQLite.openDatabaseAsync(DB_NAME);
  await db.execAsync("PRAGMA journal_mode = WAL;");
  await db.execAsync("PRAGMA foreign_keys = ON;");

  const { user_version: currentVersion } = (await db.getFirstAsync<{ user_version: number }>(
    "PRAGMA user_version;",
  )) ?? { user_version: 0 };

  for (let version = currentVersion; version < MIGRATIONS.length; version++) {
    const migration = MIGRATIONS[version];
    if (!migration) continue;
    await db.withExclusiveTransactionAsync(async (txn) => {
      await txn.execAsync(migration);
      await txn.execAsync(`PRAGMA user_version = ${version + 1};`);
    });
  }

  if (currentVersion < MIGRATIONS.length) {
    await backfillAfterSchemaChange(db);
  }

  return db;
}

/**
 * Reference tables pulled in full. Small — a few hundred rows between them —
 * and the only ones it is cheap to fetch again from scratch. The scoped tables
 * (transactions, hire agreements, orders) are deliberately excluded: they can
 * be large, and re-pulling them on every upgrade would turn a routine install
 * into a long first sync at the counter.
 */
export const FULL_SCOPE_TABLES = [
  "products", "product_variants", "categories", "price_lists", "price_list_items",
  "price_list_scopes", "price_list_item_tiers", "stock_levels", "stores",
  "hire_policies", "lay_buy_policies", "damage_fee_tiers", "staff", "devices", "settings",
  "institutions", "institution_price_groups", "faculties", "institution_regalia_specs",
  "bank_accounts",
];

/**
 * After the local schema changes, make the reference tables pull again from
 * scratch.
 *
 * applyPulledRows drops columns this build has never heard of, which is what
 * lets the server add a column without bricking tablets in the field. But the
 * watermark still advances past those rows — so the discarded value is gone for
 * good unless the row happens to change again.
 *
 * That is not hypothetical. The branch logo was written server-side while the
 * tablets were still on the previous build; the pull fetched the rows, dropped
 * `logo_data_uri` because the local table had no such column, and moved the
 * watermark past them. Installing the build that added the column changed
 * nothing, because `updated_at > watermark` then matched no row: every receipt
 * kept printing without a logo, and no amount of syncing would have fixed it.
 *
 * Clearing the watermark costs one re-pull of reference data on an upgrade and
 * removes the whole class — any column added by a local migration is backfilled
 * on the next sync rather than being silently absent forever.
 */
async function backfillAfterSchemaChange(db: SQLite.SQLiteDatabase): Promise<void> {
  const placeholders = FULL_SCOPE_TABLES.map((_, index) => `$t${index}`).join(", ");
  const params = Object.fromEntries(FULL_SCOPE_TABLES.map((table, index) => [`$t${index}`, table]));
  await db.runAsync(`delete from _watermarks where "table" in (${placeholders})`, params);
}

/** Test/dev only — drops and recreates the local database from scratch. */
export async function resetDb(): Promise<void> {
  const db = await getDb();
  await db.closeAsync();
  await SQLite.deleteDatabaseAsync(DB_NAME);
  dbPromise = null;
}
