import { createRequire } from "node:module";
import type { DatabaseSync as DatabaseSyncType } from "node:sqlite";

// Vitest 2's resolver does not know node:sqlite is a builtin (it strips the
// prefix and looks for a package called "sqlite"), so load it through Node.
const { DatabaseSync } = createRequire(import.meta.url)(
  "node:sqlite",
) as typeof import("node:sqlite");
import type { MigrationTarget } from "../lib/db/migrate";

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
