import "react-native-get-random-values";
import { v7 as uuidv7 } from "uuid";
import type { BatchedWrite, MutationOp, SyncTable } from "@sammys/sync";
import { createMutation } from "@sammys/sync";
import { getDb } from "../db";
import { toSqliteParams } from "../db/bindValue";

/**
 * The one write path every screen uses: commit to local SQLite first, queue the
 * same row for sync second (CLAUDE.md rule 10's shape, generalised past receipts to
 * every write — "commit locally, queue the network part, never make the sale wait
 * on it"). Both happen in one SQLite transaction so a crash between them can't
 * leave a row on the tablet with no corresponding outbox entry, which would strand
 * it there forever.
 */
export async function writeLocal(
  table: SyncTable,
  op: MutationOp,
  payload: Record<string, unknown>,
): Promise<string> {
  const rowId = (payload.id as string | undefined) ?? uuidv7();
  const row = { ...payload, id: rowId };
  const db = await getDb();

  await db.withExclusiveTransactionAsync(async (txn) => {
    const columns = Object.keys(row);
    const columnList = columns.map((c) => `"${c}"`).join(", ");
    const placeholders = columns.map((c) => `$${c}`).join(", ");
    const params = toSqliteParams(row);

    if (op === "insert") {
      await txn.runAsync(`insert into "${table}" (${columnList}) values (${placeholders})`, params);
    } else {
      const updateSet = columns
        .filter((c) => c !== "id")
        .map((c) => `"${c}" = $${c}`)
        .join(", ");
      await txn.runAsync(`update "${table}" set ${updateSet} where id = $id`, params);
    }

    const mutation = createMutation({
      id: uuidv7(),
      table,
      op,
      rowId,
      payload: row,
      now: new Date().toISOString(),
    });
    await txn.runAsync(
      `insert into _outbox (id, "table", op, row_id, payload, created_at, attempts, last_attempt_at, last_error, next_retry_at, status)
       values ($id, $table, $op, $rowId, $payload, $createdAt, 0, null, null, null, 'pending')`,
      {
        $id: mutation.id,
        $table: mutation.table,
        $op: mutation.op,
        $rowId: mutation.rowId,
        $payload: JSON.stringify(mutation.payload),
        $createdAt: mutation.createdAt,
      },
    );
  });

  return rowId;
}

/**
 * The same commit-locally-then-queue shape as `writeLocal`, but for a set of
 * rows that only makes sense as a unit — a sale's header, lines, payments and
 * hire rows. Every row still lands in local SQLite individually (screens read
 * them exactly as before), but the outbox gets **one** `batch` entry instead of
 * one per row, so the server applies the whole set in a single transaction.
 *
 * This is not an optimisation. Pushing these rows separately cannot work: each
 * request is its own database transaction, so the header commits alone and the
 * DEFERRABLE total-validation trigger checks it against zero lines and rejects
 * it — after which every dependent row fails its foreign key. See ADR-012.
 *
 * `writes` order is preserved and is load-bearing: parents before children.
 */
export async function writeLocalBatch(writes: readonly BatchedWrite[]): Promise<void> {
  if (writes.length === 0) return;
  const db = await getDb();
  const now = new Date().toISOString();
  const anchor = writes[0]!;

  await db.withExclusiveTransactionAsync(async (txn) => {
    for (const write of writes) {
      const columns = Object.keys(write.payload);
      const columnList = columns.map((c) => `"${c}"`).join(", ");
      const placeholders = columns.map((c) => `$${c}`).join(", ");
      await txn.runAsync(
        `insert into "${write.table}" (${columnList}) values (${placeholders})`,
        toSqliteParams(write.payload),
      );
    }

    const mutation = createMutation({
      id: uuidv7(),
      table: anchor.table,
      op: "batch",
      rowId: (anchor.payload.id as string | undefined) ?? uuidv7(),
      payload: { mutations: writes as unknown as Record<string, unknown>[] },
      now,
    });
    await txn.runAsync(
      `insert into _outbox (id, "table", op, row_id, payload, created_at, attempts, last_attempt_at, last_error, next_retry_at, status)
       values ($id, $table, $op, $rowId, $payload, $createdAt, 0, null, null, null, 'pending')`,
      {
        $id: mutation.id,
        $table: mutation.table,
        $op: mutation.op,
        $rowId: mutation.rowId,
        $payload: JSON.stringify(mutation.payload),
        $createdAt: mutation.createdAt,
      },
    );
  });
}
