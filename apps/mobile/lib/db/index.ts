import * as SQLite from "expo-sqlite";
import { runMigrations } from "./migrate";
import { MIGRATIONS } from "./schema";

const DB_NAME = "sammys-boutique.db";

let dbPromise: Promise<SQLite.SQLiteDatabase> | null = null;

/**
 * Opens (once) and migrates the local database. A failed open is not cached, so
 * the next call retries instead of re-throwing a stale error forever (EBC lesson).
 */
export function getDb(): Promise<SQLite.SQLiteDatabase> {
  if (!dbPromise) {
    dbPromise = openAndMigrate().catch((error: unknown) => {
      dbPromise = null;
      throw error;
    });
  }
  return dbPromise;
}

async function openAndMigrate(): Promise<SQLite.SQLiteDatabase> {
  const db = await SQLite.openDatabaseAsync(DB_NAME);
  await db.execAsync("PRAGMA journal_mode = WAL;");

  await runMigrations(
    {
      exec: (sql) => db.execAsync(sql),
      userVersion: async () =>
        (await db.getFirstAsync<{ user_version: number }>("PRAGMA user_version;"))?.user_version ??
        0,
      // withTransactionAsync, not the exclusive variant: work inside uses `db`
      // itself, which only the shared-connection transaction sees.
      transaction: (work) => db.withTransactionAsync(work),
    },
    MIGRATIONS,
  );

  return db;
}
