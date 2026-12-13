import { createRequire } from "node:module";
import type { DatabaseSync as DatabaseSyncType } from "node:sqlite";

// Vitest 2's resolver does not know node:sqlite is a builtin (it strips the
// prefix and looks for a package called "sqlite"), so load it through Node.
const { DatabaseSync } = createRequire(import.meta.url)(
  "node:sqlite",
) as typeof import("node:sqlite");
import { type MigrationTarget, runMigrations } from "../lib/db/migrate";
import type { Db, SqlParams } from "../lib/db/port";
import { MIGRATIONS } from "../lib/db/schema";

/** node:sqlite (built into Node 22.5+) behind the migration runner's interface. */
export function memoryDb(): { db: DatabaseSyncType; target: MigrationTarget } {
  const db = new DatabaseSync(":memory:");
  const target: MigrationTarget = {
    exec: async (sql) => {
      db.exec(sql);
    },
    userVersion: async () =>
      (db.prepare("PRAGMA user_version").get() as { user_version: number }).user_version,
    transaction: async (work) => {
      db.exec("BEGIN");
      try {
        await work();
        db.exec("COMMIT");
      } catch (error) {
        db.exec("ROLLBACK");
        throw error;
      }
    },
  };
  return { db, target };
}

/**
 * A migrated in-memory database behind the app's `Db` interface, so the real
 * repositories (completeSale, voidSale, …) run against the real schema.
 */
export async function testDb(): Promise<{ raw: DatabaseSyncType; db: Db }> {
  const { db: raw, target } = memoryDb();
  await runMigrations(target, MIGRATIONS);
  const db: Db = {
    run: async (sql, params = {}) => {
      raw.prepare(sql).run(params);
    },
    all: async <T>(sql: string, params: SqlParams = {}) => raw.prepare(sql).all(params) as T[],
    first: async <T>(sql: string, params: SqlParams = {}) =>
      (raw.prepare(sql).get(params) as T | undefined) ?? null,
    transaction: async (work) => {
      raw.exec("BEGIN");
      try {
        await work();
        raw.exec("COMMIT");
      } catch (error) {
        raw.exec("ROLLBACK");
        throw error;
      }
    },
  };
  return { raw, db };
}
