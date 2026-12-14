import { nextReceiptSeq } from "@sammys/core";
import {
  LOCAL_CACHE_COLUMNS,
  type LocalStore,
  type MutationOp,
  type MutationStatus,
  type QueuedMutation,
  type SyncTable,
  type WatermarkStore,
} from "@sammys/sync";
import type { Db, SqlValue } from "../db/port";
import { refreshAverageCache } from "../stock/costs";

/**
 * The device side of the sync engine (ADR-017): the `_outbox` queue, the pull
 * watermarks, and writing pulled rows into SQLite.
 *
 * `_watermarks` also holds two bookkeeping rows whose names start with `__`, so
 * they can never clash with a table name: the account the watermarks belong to
 * and the time of the last complete backup.
 */

const USER_KEY = "__user__";
const LAST_BACKUP_KEY = "__last_backup__";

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

function toMutation(row: OutboxRow): QueuedMutation {
  return {
    id: row.id,
    table: row.table as SyncTable,
    op: row.op as MutationOp,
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

function toSql(value: unknown): SqlValue {
  if (value === null || value === undefined) return null;
  if (typeof value === "number" || typeof value === "string") return value;
  if (typeof value === "boolean") return value ? 1 : 0;
  return JSON.stringify(value);
}

export interface DeviceInfo {
  readonly id: string;
  readonly receiptPrefix: string;
}

export function sqliteLocalStore(db: Db, device: DeviceInfo): LocalStore {
  const columnCache = new Map<string, Set<string>>();

  async function localColumns(table: string): Promise<Set<string>> {
    let columns = columnCache.get(table);
    if (!columns) {
      const info = await db.all<{ name: string }>(`pragma table_info("${table}")`);
      columns = new Set(info.map((c) => c.name));
      columnCache.set(table, columns);
    }
    return columns;
  }

  return {
    async getQueuedMutations() {
      // rowid is insertion order: the order the changes were made.
      const rows = await db.all<OutboxRow>(
        `select id, "table", op, row_id, payload, created_at, attempts, last_attempt_at,
                last_error, next_retry_at, status
         from _outbox where status <> 'synced' order by rowid`,
      );
      return rows.map(toMutation);
    },

    async saveMutation(mutation) {
      if (mutation.status === "synced") {
        // The server has it; the queue only keeps what still needs doing.
        await db.run("delete from _outbox where id = $id", { $id: mutation.id });
        return;
      }
      await db.run(
        `update _outbox set attempts = $attempts, last_attempt_at = $lastAttemptAt,
           last_error = $lastError, next_retry_at = $nextRetryAt, status = $status
         where id = $id`,
        {
          $id: mutation.id,
          $attempts: mutation.attempts,
          $lastAttemptAt: mutation.lastAttemptAt,
          $lastError: mutation.lastError,
          $nextRetryAt: mutation.nextRetryAt,
          $status: mutation.status,
        },
      );
    },

    async getWatermarks() {
      const rows = await db.all<{ table: string; value: string | null }>(
        `select "table", value from _watermarks where "table" not like '\\_\\_%' escape '\\'`,
      );
      const store: Record<string, string | null> = {};
      for (const row of rows) store[row.table] = row.value;
      return store as WatermarkStore;
    },

    async saveWatermark(table, value) {
      await db.run(
        `insert into _watermarks ("table", value) values ($table, $value)
         on conflict ("table") do update set value = excluded.value`,
        { $table: table, $value: value },
      );
    },

    async applyPulledRows(table, rows) {
      const syncTable = table as SyncTable;
      const columns = await localColumns(table);
      const cacheColumns = new Set(LOCAL_CACHE_COLUMNS[syncTable] ?? []);
      const pending = new Set(
        (
          await db.all<{ row_id: string }>(
            `select row_id from _outbox where "table" = $table and status <> 'synced'`,
            { $table: table },
          )
        ).map((r) => r.row_id),
      );
      const touchedProducts = new Set<string>();

      await db.transaction(async () => {
        for (const row of rows) {
          const id = row.id;
          if (typeof id !== "string") continue;
          // This device has a change to this row the server has not seen yet. The
          // push will settle it, and the next pull brings back whichever version won.
          if (pending.has(id)) continue;

          const names = Object.keys(row).filter((c) => columns.has(c));
          const params: Record<string, SqlValue> = {};
          for (const name of names) {
            params[`$${name}`] = cacheColumns.has(name) ? null : toSql(row[name]);
          }
          const updates = names.filter((c) => c !== "id" && !cacheColumns.has(c));
          await db.run(
            `insert into "${table}" (${names.map((c) => `"${c}"`).join(", ")})
             values (${names.map((c) => `$${c}`).join(", ")})
             on conflict (id) do ${
               updates.length === 0
                 ? "nothing"
                 : `update set ${updates.map((c) => `"${c}" = excluded."${c}"`).join(", ")}`
             }`,
            params,
          );

          if (table === "products") touchedProducts.add(id);
          if (table === "stock_movements" && typeof row.product_id === "string") {
            touchedProducts.add(row.product_id);
          }
        }

        // The average cost is never taken from the other device: recompute it from
        // this device's own copy of the ledger (ADR-011).
        for (const productId of touchedProducts) await refreshAverageCache(db, productId);

        if (table === "sales") await moveReceiptSeqPastKnown(db, device);
      });
    },
  };
}

async function moveReceiptSeqPastKnown(db: Db, device: DeviceInfo): Promise<void> {
  const current = await db.first<{ next_receipt_seq: number }>(
    "select next_receipt_seq from _device where id = $id",
    { $id: device.id },
  );
  if (!current) return;
  const known = await db.all<{ receipt_no: string }>(
    "select receipt_no from sales where receipt_no like $pattern",
    { $pattern: `${device.receiptPrefix}-%` },
  );
  const next = nextReceiptSeq(
    device.receiptPrefix,
    known.map((r) => r.receipt_no),
    current.next_receipt_seq,
  );
  if (next !== current.next_receipt_seq) {
    await db.run("update _device set next_receipt_seq = $next where id = $id", {
      $next: next,
      $id: device.id,
    });
  }
}

// --- Bookkeeping the backup screen reads ---------------------------------------

export interface OutboxSummary {
  readonly pending: number;
  readonly failed: number;
}

export async function outboxSummary(db: Db): Promise<OutboxSummary> {
  const row = await db.first<{ pending: number; failed: number }>(
    `select coalesce(sum(status in ('pending', 'syncing')), 0) as pending,
            coalesce(sum(status = 'failed'), 0) as failed
     from _outbox`,
  );
  return { pending: row?.pending ?? 0, failed: row?.failed ?? 0 };
}

export interface FailedChange {
  readonly id: string;
  readonly table: string;
  readonly op: string;
  readonly createdAt: string;
  readonly attempts: number;
  readonly error: string | null;
}

export async function listFailedChanges(db: Db): Promise<FailedChange[]> {
  const rows = await db.all<OutboxRow>(
    `select id, "table", op, row_id, payload, created_at, attempts, last_attempt_at, last_error,
            next_retry_at, status
     from _outbox where status = 'failed' order by rowid`,
  );
  return rows.map((r) => ({
    id: r.id,
    table: r.table,
    op: r.op,
    createdAt: r.created_at,
    attempts: r.attempts,
    error: r.last_error,
  }));
}

/** A person has looked at it: give it a fresh set of automatic retries. */
export async function retryFailedChanges(db: Db, id?: string): Promise<void> {
  await db.run(
    `update _outbox set status = 'pending', attempts = 0, next_retry_at = null
     where status = 'failed' ${id ? "and id = $id" : ""}`,
    id ? { $id: id } : {},
  );
}

async function readMeta(db: Db, key: string): Promise<string | null> {
  const row = await db.first<{ value: string | null }>(
    `select value from _watermarks where "table" = $key`,
    { $key: key },
  );
  return row?.value ?? null;
}

async function writeMeta(db: Db, key: string, value: string | null): Promise<void> {
  await db.run(
    `insert into _watermarks ("table", value) values ($key, $value)
     on conflict ("table") do update set value = excluded.value`,
    { $key: key, $value: value },
  );
}

export const lastBackupAt = (db: Db) => readMeta(db, LAST_BACKUP_KEY);
export const setLastBackupAt = (db: Db, at: string) => writeMeta(db, LAST_BACKUP_KEY, at);

/**
 * Called on sign-in. The watermarks say "everything up to here is on this device"
 * for one account; signing in to a different account must pull that account from
 * the start.
 */
export async function bindAccount(db: Db, userId: string): Promise<void> {
  const previous = await readMeta(db, USER_KEY);
  if (previous === userId) return;
  await db.transaction(async () => {
    await db.run(`delete from _watermarks where "table" not like '\\_\\_%' escape '\\'`);
    await db.run(`delete from _watermarks where "table" = $key`, { $key: LAST_BACKUP_KEY });
    await writeMeta(db, USER_KEY, userId);
  });
}
