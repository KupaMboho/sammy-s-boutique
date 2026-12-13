import type { SQLiteDatabase } from "expo-sqlite";

export type SqlValue = string | number | null;
export type SqlParams = Readonly<Record<string, SqlValue>>;

/**
 * The few database calls the repositories need. The app passes expo-sqlite
 * through `expoDb`; tests pass node:sqlite (test/sqlite.ts), so every sale, void
 * and refund writer runs against the real schema in CI.
 *
 * Parameters are named with a `$` prefix: `{ $id: "…" }`.
 */
export interface Db {
  run(sql: string, params?: SqlParams): Promise<void>;
  all<T>(sql: string, params?: SqlParams): Promise<T[]>;
  first<T>(sql: string, params?: SqlParams): Promise<T | null>;
  /** All or nothing. Never nest. */
  transaction(work: () => Promise<void>): Promise<void>;
}

export function expoDb(db: SQLiteDatabase): Db {
  return {
    run: async (sql, params = {}) => {
      await db.runAsync(sql, params);
    },
    all: (sql, params = {}) => db.getAllAsync(sql, params),
    first: async (sql, params = {}) => (await db.getFirstAsync(sql, params)) ?? null,
    transaction: (work) => db.withTransactionAsync(work),
  };
}
