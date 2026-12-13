/**
 * Applies pending migrations in order, each in its own transaction together with
 * the `user_version` bump, so a crash mid-migration leaves the database at the
 * previous version rather than half-migrated.
 *
 * Written against a tiny interface so the same code runs on expo-sqlite in the app
 * and on node:sqlite in tests.
 */

export interface MigrationTarget {
  /** Runs one or more statements. */
  exec(sql: string): Promise<void>;
  /** Current `PRAGMA user_version`. */
  userVersion(): Promise<number>;
  /** Runs `work` in an exclusive transaction; rolls back if it throws. */
  transaction(work: () => Promise<void>): Promise<void>;
}

export interface MigrationResult {
  readonly from: number;
  readonly to: number;
}

export class MigrationError extends Error {
  constructor(
    message: string,
    readonly version: number,
  ) {
    super(message);
    this.name = "MigrationError";
  }
}

export async function runMigrations(
  target: MigrationTarget,
  migrations: readonly string[],
): Promise<MigrationResult> {
  const from = await target.userVersion();

  if (from > migrations.length) {
    // A newer build wrote this database and an older one was reinstalled over it.
    // Running against a schema we do not know would corrupt data; refuse instead.
    throw new MigrationError(
      `This database is version ${from} but this app only knows ${migrations.length}. Install the latest version of the app.`,
      from,
    );
  }

  for (let version = from; version < migrations.length; version++) {
    const sql = migrations[version];
    if (sql === undefined) continue;
    try {
      await target.transaction(async () => {
        await target.exec(sql);
        await target.exec(`PRAGMA user_version = ${version + 1};`);
      });
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error);
      throw new MigrationError(`Migration to v${version + 1} failed: ${reason}`, version + 1);
    }
  }

  return { from, to: migrations.length };
}
