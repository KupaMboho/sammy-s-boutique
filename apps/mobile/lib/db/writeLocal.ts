import { type SyncTable, createMutation } from "@sammys/sync";
import type { Db, SqlValue } from "./port";

export type Row = Readonly<Record<string, SqlValue>>;

export interface WriteContext {
  readonly deviceId: string;
  /** UTC ISO-8601: one clock reading per user action, shared by every row it writes. */
  readonly now: string;
  readonly newId: () => string;
  /** The person using the app (ADR-018); stamped on every row they create. */
  readonly staffId?: string | null;
}

/** The shared columns every synced row carries (rule 6), minus the id, plus who wrote it. */
export function shared(ctx: WriteContext) {
  return {
    created_at: ctx.now,
    updated_at: ctx.now,
    deleted_at: null,
    device_id: ctx.deviceId,
    staff_id: ctx.staffId ?? null,
  } as const;
}

async function enqueue(
  db: Db,
  ctx: WriteContext,
  table: SyncTable,
  op: "insert" | "update",
  rowId: string,
  payload: Row,
): Promise<void> {
  const mutation = createMutation({ id: ctx.newId(), table, op, rowId, payload, now: ctx.now });
  await db.run(
    `insert into _outbox (id, "table", op, row_id, payload, created_at, status)
     values ($id, $table, $op, $rowId, $payload, $createdAt, 'pending')`,
    {
      $id: mutation.id,
      $table: mutation.table,
      $op: mutation.op,
      $rowId: mutation.rowId,
      $payload: JSON.stringify(mutation.payload),
      $createdAt: mutation.createdAt,
    },
  );
}

function params(row: Row): Record<string, SqlValue> {
  const out: Record<string, SqlValue> = {};
  for (const [key, value] of Object.entries(row)) out[`$${key}`] = value;
  return out;
}

/**
 * Inserts a row and queues it for sync. Call inside `db.transaction` so the row
 * and its outbox entry land together or not at all.
 */
export async function insertRow(
  db: Db,
  ctx: WriteContext,
  table: SyncTable,
  row: Row & { readonly id: string },
): Promise<void> {
  const columns = Object.keys(row);
  await db.run(
    `insert into "${table}" (${columns.map((c) => `"${c}"`).join(", ")})
     values (${columns.map((c) => `$${c}`).join(", ")})`,
    params(row),
  );
  await enqueue(db, ctx, table, "insert", row.id, row);
}

/** Updates some columns (and `updated_at`) and queues the change for sync. */
export async function updateRow(
  db: Db,
  ctx: WriteContext,
  table: SyncTable,
  id: string,
  changes: Row,
): Promise<void> {
  const row: Row = { ...changes, updated_at: ctx.now };
  const sets = Object.keys(row).map((c) => `"${c}" = $${c}`);
  await db.run(`update "${table}" set ${sets.join(", ")} where id = $id`, {
    ...params(row),
    $id: id,
  });
  await enqueue(db, ctx, table, "update", id, { id, ...row });
}
