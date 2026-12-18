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

/**
 * Runs transactions one at a time. expo-sqlite has one connection, so a sync
 * cycle applying pulled rows and a sale being saved at the same moment would
 * otherwise both send BEGIN, and the second fails with "cannot start a
 * transaction within a transaction". Queued, the sale simply waits a few ms.
 * (Nesting stays forbidden: a nested call would wait on itself.)
 */
export function oneAtATime(
  begin: (work: () => Promise<void>) => Promise<void>,
): (work: () => Promise<void>) => Promise<void> {
  let queue: Promise<void> = Promise.resolve();
  return (work) => {
    const run = queue.then(() => begin(work));
    queue = run.catch(() => undefined);
    return run;
  };
}

export function expoDb(db: SQLiteDatabase): Db {
  return {
    run: async (sql, params = {}) => {
      await db.runAsync(sql, params);
    },
    all: (sql, params = {}) => db.getAllAsync(sql, params),
    first: async (sql, params = {}) => (await db.getFirstAsync(sql, params)) ?? null,
    transaction: oneAtATime((work) => db.withTransactionAsync(work)),
  };
}
