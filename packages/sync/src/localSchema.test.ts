/**
 * Every table the engine pulls must have somewhere on the tablet to land.
 *
 * This has already gone wrong once. `price_lists` and `price_list_items` sat in
 * TABLE_SYNC_SCOPE as "full" from the day the scope map was written, with no
 * local table to insert into — so every sync cycle threw twice, and because
 * each table's pull is separately trapped, the only symptom was a permanent
 * warning badge nobody could explain. The counter ran for weeks with no price
 * lists and no error that said so.
 *
 * The same shape of mistake is easy to repeat: adding a table to the scope map
 * is one line, and adding the local migration for it is somewhere else
 * entirely. So the two are checked against each other here.
 *
 * The POS app has no test runner of its own, and this package cannot import
 * from an app, so the migration file is read as text and its `create table`
 * statements are parsed out. Crude, but it reads the real file — a hand-copied
 * list of table names would drift in exactly the way this exists to prevent.
 */

import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { TABLE_SYNC_SCOPE } from "./types";

const SCHEMA_PATH = fileURLToPath(new URL("../../../apps/pos/lib/db/schema.ts", import.meta.url));

/**
 * Table names the local schema ends up with, replaying the statements in order.
 *
 * Order matters and this used to ignore it: every `create table` was collected
 * first, then every rename applied. A table rebuild renames the old table away
 * *before* recreating it under the original name —
 *
 *   alter table deliveries rename to deliveries_v20;
 *   create table deliveries (...);
 *   drop table deliveries_v20;
 *
 * — so the rename deleted the name the create had just added, and this claimed
 * the tablet had no `deliveries` table when it plainly does. The v21 delivery
 * rebuild tripped it and the failure was read as the schema being wrong rather
 * than the parser.
 */
function localTables(): Set<string> {
  const source = readFileSync(SCHEMA_PATH, "utf8");
  const tables = new Set<string>();

  const statement =
    /(?:create\s+table\s+(?:if\s+not\s+exists\s+)?([a-z_][a-z0-9_]*))|(?:alter\s+table\s+([a-z_][a-z0-9_]*)\s+rename\s+to\s+([a-z_][a-z0-9_]*))|(?:drop\s+table\s+(?:if\s+exists\s+)?([a-z_][a-z0-9_]*))/gi;

  for (const match of source.matchAll(statement)) {
    const [, created, renamedFrom, renamedTo, dropped] = match;
    if (created !== undefined) tables.add(created);
    else if (renamedFrom !== undefined && renamedTo !== undefined) {
      tables.delete(renamedFrom);
      tables.add(renamedTo);
    } else if (dropped !== undefined) tables.delete(dropped);
  }
  return tables;
}

describe("the tablet's local schema", () => {
  const local = localTables();

  const pulled = Object.entries(TABLE_SYNC_SCOPE)
    .filter(([, scope]) => scope !== "never")
    .map(([table]) => table);

  it("has a table for everything the engine pulls", () => {
    const missing = pulled.filter((table) => !local.has(table));
    expect(missing, `no local table for: ${missing.join(", ")}`).toEqual([]);
  });

  it("parsed the schema at all — a silently empty result would pass everything", () => {
    expect(local.size).toBeGreaterThan(10);
    expect(local.has("product_variants")).toBe(true);
  });

  it("leaves no rebuild scratch table behind", () => {
    // A table rebuild that forgets its rename leaves `x_new` as the live table
    // and drops the real one, which loses the data it was copying.
    const leftovers = [...local].filter((table) => table.endsWith("_new"));
    expect(leftovers).toEqual([]);
  });
});

describe("the schema parser itself", () => {
  it("survives a table rebuild, which renames away and recreates", () => {
    // SQLite cannot drop NOT NULL in place, so a rebuild is the only way to
    // relax a column — deliveries (v21) and any future one. The parser must
    // read that as "the table still exists", not as "the table is gone".
    const local = localTables();
    expect(local.has("deliveries")).toBe(true);
    expect(local.has("deliveries_v20")).toBe(false);
  });
});
