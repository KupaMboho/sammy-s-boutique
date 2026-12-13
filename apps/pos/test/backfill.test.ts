import { describe, expect, it } from "vitest";
import { TABLE_SYNC_SCOPE } from "@sammys/sync";
import { FULL_SCOPE_TABLES } from "../lib/db";

describe("watermark backfill after a schema change", () => {
  it("covers exactly the tables pulled in full", () => {
    // Drift here is silent and expensive: a table left out keeps whatever the
    // old build discarded, forever. That is how the branch logo went missing
    // from every receipt after the column was added.
    const pulledInFull = Object.entries(TABLE_SYNC_SCOPE)
      .filter(([, scope]) => scope === "full")
      .map(([table]) => table)
      .sort();
    expect([...FULL_SCOPE_TABLES].sort()).toEqual(pulledInFull);
  });

  it("excludes the scoped tables, which are too big to refetch on every upgrade", () => {
    const scoped = Object.entries(TABLE_SYNC_SCOPE)
      .filter(([, scope]) => scope === "scoped")
      .map(([table]) => table);
    for (const table of scoped) {
      expect(FULL_SCOPE_TABLES).not.toContain(table);
    }
  });
});
