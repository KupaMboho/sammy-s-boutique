/**
 * Every pulled table must be ordered by a column it actually has.
 *
 * The pull does `.order(cursor).gt(cursor, watermark)`, and the cursor is a
 * lookup with a default of "updated_at". A table without that column falls
 * through to the default and throws `column X.updated_at does not exist` on
 * every cycle, for ever.
 *
 * This has already cost real money. `lay_buy_policies` is insert-only and has
 * only `created_at`, exactly like `hire_policies` — but it was never added to
 * the map. Its pull failed on every sync on every tablet, so the lay-buy terms
 * set in the portal never reached a single till, and every counter refused to
 * start a lay-buy while the portal insisted the terms were set. Nothing said
 * why: one failing table does not stop the others, it only leaves the sync
 * carrying a permanent error nobody could place.
 *
 * Checked against the local schema rather than the server, because the local
 * migration is in this repo and is the same shape as the server table. The
 * file is read as text for the reasons given in localSchema.test.ts.
 */

import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { TABLE_SYNC_SCOPE } from "./types";

const SCHEMA_PATH = fileURLToPath(new URL("../../../apps/pos/lib/db/schema.ts", import.meta.url));
const CLIENT_PATH = fileURLToPath(new URL("../../../apps/pos/lib/sync/remoteClient.ts", import.meta.url));

/** Columns each local table ends up with, replaying statements in source order. */
function localColumns(): Map<string, Set<string>> {
  const source = readFileSync(SCHEMA_PATH, "utf8");
  const tables = new Map<string, Set<string>>();

  const statement =
    /create\s+table\s+(?:if\s+not\s+exists\s+)?([a-z_][a-z0-9_]*)\s*\(([\s\S]*?)\);|alter\s+table\s+([a-z_][a-z0-9_]*)\s+add\s+column\s+([a-z_][a-z0-9_]*)|alter\s+table\s+([a-z_][a-z0-9_]*)\s+rename\s+to\s+([a-z_][a-z0-9_]*)|drop\s+table\s+(?:if\s+exists\s+)?([a-z_][a-z0-9_]*)/gi;

  for (const m of source.matchAll(statement)) {
    const [, created, body, alterTable, addedColumn, renameFrom, renameTo, dropped] = m;
    if (created !== undefined && body !== undefined) {
      const columns = new Set<string>();
      for (const line of body.split(",")) {
        const name = line.trim().match(/^([a-z_][a-z0-9_]*)\s+/i);
        // Skip table-level clauses that are not columns.
        if (name && !/^(primary|unique|check|foreign|constraint)$/i.test(name[1])) {
          columns.add(name[1]);
        }
      }
      tables.set(created, columns);
    } else if (alterTable !== undefined && addedColumn !== undefined) {
      tables.get(alterTable)?.add(addedColumn);
    } else if (renameFrom !== undefined && renameTo !== undefined) {
      const existing = tables.get(renameFrom);
      tables.delete(renameFrom);
      if (existing) tables.set(renameTo, existing);
    } else if (dropped !== undefined) {
      tables.delete(dropped);
    }
  }
  return tables;
}

/** The cursor the client would actually use for a table, default included. */
function cursorFor(table: string): string {
  const source = readFileSync(CLIENT_PATH, "utf8");
  const block = source.match(/const CURSOR_COLUMN[^{]*\{([\s\S]*?)\n\};/);
  if (!block) throw new Error("CURSOR_COLUMN not found — has remoteClient.ts moved?");
  const entry = block[1].match(
    new RegExp(`(?:^|\\n)\\s*${table}:\\s*"(recorded_at|updated_at|created_at)"`),
  );
  return entry ? entry[1] : "updated_at";
}

describe("every pulled table is ordered by a column it has", () => {
  const pulled = Object.entries(TABLE_SYNC_SCOPE)
    .filter(([, scope]) => scope !== "never")
    .map(([table]) => table);

  it("covers a non-trivial number of tables, so a broken parse cannot pass silently", () => {
    expect(pulled.length).toBeGreaterThan(20);
  });

  it.each(pulled)("%s", (table) => {
    const columns = localColumns().get(table);
    // Table existence is localSchema.test.ts's job; this only judges tables
    // that are there, so one failure is not reported as two.
    if (!columns) return;
    expect(columns.has(cursorFor(table))).toBe(true);
  });
});
