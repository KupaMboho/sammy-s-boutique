import type { LocalStore } from "@sammys/sync";
import type { QueuedMutation, MutationStatus } from "@sammys/sync";
import type { WatermarkStore } from "@sammys/sync";
import { getDb } from "../db";
import { toSqliteParams } from "../db/bindValue";

/** Most local tables key on `id`; the handful of composite-key tables need to say so. */
const PRIMARY_KEY_COLUMNS: Record<string, readonly string[]> = {
  stock_levels: ["store_id", "variant_id"],
  settings: ["store_id", "key"],
};

function primaryKeyColumns(table: string): readonly string[] {
  return PRIMARY_KEY_COLUMNS[table] ?? ["id"];
}

interface OutboxRow {
  id: string;
  table: string;
  op: string;
  row_id: string;
  payload: string;
  created_at: string;
  attempts: number;
  last_attempt_at: string | null;
  last_error: string | null;
  next_retry_at: string | null;
  status: string;
}

function rowToMutation(row: OutboxRow): QueuedMutation {
  return {
    id: row.id,
    table: row.table as QueuedMutation["table"],
    op: row.op as QueuedMutation["op"],
    rowId: row.row_id,
    payload: JSON.parse(row.payload) as Record<string, unknown>,
    createdAt: row.created_at,
    attempts: row.attempts,
    lastAttemptAt: row.last_attempt_at,
    lastError: row.last_error,
    nextRetryAt: row.next_retry_at,
    status: row.status as MutationStatus,
  };
}

/**
 * expo-sqlite-backed implementation of @sammys/sync's LocalStore. Deliberately thin —
 * all the actual sync logic (retry scheduling, watermark math, what counts as
 * "due") lives in the tested pure package; this only does I/O.
 */
export const sqliteLocalStore: LocalStore = {
  async getQueuedMutations() {
    const db = await getDb();
    const rows = await db.getAllAsync<OutboxRow>(
      `select * from _outbox where status != 'synced' order by created_at asc`,
    );
    return rows.map(rowToMutation);
  },

  async saveMutation(mutation: QueuedMutation) {
    const db = await getDb();
    await db.runAsync(
      `insert into _outbox (id, "table", op, row_id, payload, created_at, attempts, last_attempt_at, last_error, next_retry_at, status)
       values ($id, $table, $op, $rowId, $payload, $createdAt, $attempts, $lastAttemptAt, $lastError, $nextRetryAt, $status)
       on conflict(id) do update set
         attempts = excluded.attempts,
         last_attempt_at = excluded.last_attempt_at,
         last_error = excluded.last_error,
         next_retry_at = excluded.next_retry_at,
         status = excluded.status`,
      {
        $id: mutation.id,
        $table: mutation.table,
        $op: mutation.op,
        $rowId: mutation.rowId,
        $payload: JSON.stringify(mutation.payload),
        $createdAt: mutation.createdAt,
        $attempts: mutation.attempts,
        $lastAttemptAt: mutation.lastAttemptAt,
        $lastError: mutation.lastError,
        $nextRetryAt: mutation.nextRetryAt,
        $status: mutation.status,
      },
    );
  },

  async getWatermarks() {
    const db = await getDb();
    const rows = await db.getAllAsync<{ table: string; watermark: string }>(`select * from _watermarks`);
    const store: Record<string, string> = {};
    for (const row of rows) store[row.table] = row.watermark;
    return store as WatermarkStore;
  },

  async saveWatermark(table: string, value: string) {
    const db = await getDb();
    await db.runAsync(
      `insert into _watermarks ("table", watermark) values ($table, $watermark)
       on conflict("table") do update set watermark = excluded.watermark`,
      { $table: table, $watermark: value },
    );
  },

  async applyPulledRows(table: string, rows: readonly Record<string, unknown>[]) {
    if (rows.length === 0) return;
    const db = await getDb();
    const keyColumns = primaryKeyColumns(table);

    // Only write columns this installed build actually has.
    //
    // Pulled rows carry the server's column shape, and this used to insert all
    // of them verbatim — which quietly made every additive server migration a
    // breaking change for tablets already in the field. Adding
    // product_variants.type server-side did exactly that: SQLite rejected the
    // insert with "no column named type", the catalogue stopped updating at the
    // counter, and the only cure was reinstalling the app.
    //
    // A tablet cannot use a column its build has never heard of, so dropping it
    // loses nothing — the column starts being stored once that build ships its
    // matching local migration. This is what lets the server move first, which
    // an offline-first system with binaries in the field has to be able to do.
    const localColumns = new Set(
      (await db.getAllAsync<{ name: string }>(`pragma table_info("${table}")`)).map((c) => c.name),
    );

    await db.withExclusiveTransactionAsync(async (txn) => {
      for (const pulled of rows) {
        const row = Object.fromEntries(
          Object.entries(pulled).filter(([column]) => localColumns.has(column)),
        );
        // Nothing recognisable in this row — skip rather than emit invalid SQL.
        if (Object.keys(row).length === 0) continue;
        const columns = Object.keys(row);
        const columnList = columns.map((c) => `"${c}"`).join(", ");
        const placeholders = columns.map((c) => `$${c}`).join(", ");
        const conflictTarget = keyColumns.map((c) => `"${c}"`).join(", ");
        const updateSet = columns
          .filter((c) => !keyColumns.includes(c))
          .map((c) => `"${c}" = excluded."${c}"`)
          .join(", ");
        const params = toSqliteParams(row);
        await txn.runAsync(
          updateSet.length > 0
            ? `insert into "${table}" (${columnList}) values (${placeholders})
               on conflict(${conflictTarget}) do update set ${updateSet}`
            : `insert into "${table}" (${columnList}) values (${placeholders})
               on conflict(${conflictTarget}) do nothing`,
          params,
        );
      }
    });
  },
};
