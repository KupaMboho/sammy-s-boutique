import { SEED_PRODUCTS_CSV, parseSeedCatalogue } from "@sammys/core";
import { createMutation } from "@sammys/sync";
import type { SQLiteDatabase } from "expo-sqlite";
import { toSqliteParams } from "../db/bindValue";
import { newId, seedId } from "../db/ids";
import { planSeedImport } from "./plan";

/**
 * First-run import of the seed catalogue. Runs once per device: `_device.seed_imported_at`
 * records it. Rows and their outbox entries are written in one transaction, so a
 * crash leaves either everything or nothing. `insert or ignore` makes a re-run
 * after a partial failure harmless, because ids are deterministic.
 */
export async function importSeedIfNeeded(db: SQLiteDatabase, deviceId: string): Promise<number> {
  const device = await db.getFirstAsync<{ seed_imported_at: string | null }>(
    "select seed_imported_at from _device where id = $id",
    { $id: deviceId },
  );
  if (device?.seed_imported_at) return 0;

  const parsed = parseSeedCatalogue(SEED_PRODUCTS_CSV);
  if (parsed.errors.length > 0) {
    // The CSV ships inside the app and is tested in CI, so this means a bad build.
    throw new Error(`Seed catalogue is invalid: ${parsed.errors.join("; ")}`);
  }

  const now = new Date().toISOString();
  const planned = planSeedImport(parsed.products, { now, deviceId, seedId });

  await db.withTransactionAsync(async () => {
    for (const { table, row } of planned) {
      const columns = Object.keys(row);
      await db.runAsync(
        `insert or ignore into "${table}" (${columns.map((c) => `"${c}"`).join(", ")})
         values (${columns.map((c) => `$${c}`).join(", ")})`,
        toSqliteParams(row),
      );
      const mutation = createMutation({
        id: newId(),
        table,
        op: "insert",
        rowId: String(row.id),
        payload: row,
        now,
      });
      await db.runAsync(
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
    await db.runAsync("update _device set seed_imported_at = $now where id = $id", {
      $now: now,
      $id: deviceId,
    });
  });

  return parsed.products.length;
}
