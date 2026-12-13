import NetInfo from "@react-native-community/netinfo";
import type { RemoteClient } from "@sammys/sync";
import type { BatchedWrite, PullResult, QueuedMutation } from "@sammys/sync";
import type { Json } from "@sammys/db";
import { supabase } from "../supabase";

const PULL_BATCH_SIZE = 500;

/**
 * @sammys/sync's SyncTable is a plain string union, deliberately independent of
 * @sammys/db's generated Database type (packages/sync has no dependency on the schema
 * package, by design — it stays framework- and schema-agnostic so it's reusable and
 * trivially testable). That means TypeScript can't verify SyncTable's members line
 * up with Supabase's generated table-name union on its own; this is the one place
 * that gap gets bridged, with the actual guarantee enforced by types.ts's SyncTable
 * literal list only ever naming real tables (checked by hand, not the compiler).
 */
function fromTable(name: string) {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  return supabase.from(name as any);
}

/**
 * Append-only event tables carry `recorded_at` (server commit time — the correct
 * sync cursor for them). Reference/mutable tables (catalogue, staff, customers...)
 * have no `recorded_at` at all — they're touch_updated_at-triggered, so `updated_at`
 * is their cursor instead. @sammys/sync's pure engine only ever reasons about a single
 * field called `recorded_at`; this map is what lets one generic pull() alias either
 * column to that name, so the adapter absorbs the schema's two-shapes-of-timestamp
 * quirk instead of leaking it into the tested core.
 */
const CURSOR_COLUMN: Record<string, "recorded_at" | "updated_at" | "created_at"> = {
  categories: "updated_at",
  products: "updated_at",
  product_variants: "updated_at",
  staff: "updated_at",
  devices: "updated_at",
  stores: "updated_at",
  settings: "updated_at",
  stock_levels: "updated_at",
  customers: "updated_at",
  parked_sales: "updated_at",
  shifts: "recorded_at",
  // Append-only, so they carry recorded_at and no updated_at — without these
  // the default "updated_at" cursor would query a column that doesn't exist.
  hire_returns: "recorded_at",
  hire_return_line_events: "recorded_at",
  cash_movements: "recorded_at",
  transactions: "recorded_at",
  transaction_lines: "recorded_at",
  payments: "recorded_at",
  stock_movements: "recorded_at",
  // hire_policies is insert-only (ADR-007) — no updated_at column exists at all.
  hire_policies: "created_at",
  // lay_buy_policies is insert-only for the same reason and has no updated_at
  // either. Left out, it defaulted to "updated_at" and every sync cycle threw
  // `column lay_buy_policies.updated_at does not exist` — so the terms never
  // reached a single tablet and every till refused to start a lay-buy, while
  // the portal showed them set. A test now checks every pulled table's cursor
  // column against the local schema so this cannot be missed again.
  lay_buy_policies: "created_at",
  damage_fee_tiers: "updated_at",
  hire_agreements: "updated_at",
  hire_lines: "updated_at",
  // reservation_lines has no updated_at column at all — same situation as
  // hire_policies above.
  reservation_lines: "created_at",
};

function isUniqueViolation(error: { code?: string } | null): boolean {
  return error?.code === "23505";
}

export const supabaseRemoteClient: RemoteClient = {
  async isOnline() {
    const state = await NetInfo.fetch();
    return Boolean(state.isConnected && state.isInternetReachable !== false);
  },

  async push(mutation: QueuedMutation) {
    // A whole cart in one request, so the server's DEFERRABLE total-validation
    // trigger fires once against the complete set (ADR-012). Pushing these rows
    // individually can never work: the header commits alone and is checked
    // against zero lines.
    if (mutation.op === "batch") {
      // QueuedMutation.payload is an untyped bag by design (@sammys/sync stays
      // schema-agnostic), so this is the one place the batch's shape is
      // asserted back to what the RPC's generated signature expects — the
      // same bridge fromTable() makes above, for the same reason.
      const batched = mutation.payload.mutations as BatchedWrite[];
      const { error } = await supabase.rpc("apply_mutation_batch", {
        p_mutations: batched as unknown as Json,
      });
      if (error && !isUniqueViolation(error)) return { ok: false, error: error.message };
      return { ok: true };
    }

    if (mutation.op === "insert") {
      const { error } = await fromTable(mutation.table).insert(mutation.payload);
      // A duplicate id on retry means the first attempt actually landed and only the
      // ack was lost — idempotent by construction because ids are client-generated
      // UUIDv7s (CLAUDE.md rule 8), so this is success, not a real conflict.
      if (error && !isUniqueViolation(error)) {
        return { ok: false, error: error.message };
      }
      return { ok: true };
    }

    const { error } = await fromTable(mutation.table).update(mutation.payload).eq("id", mutation.rowId);
    if (error) return { ok: false, error: error.message };
    return { ok: true };
  },

  async pull(table: string, watermark: string | null): Promise<PullResult> {
    const cursorColumn = CURSOR_COLUMN[table] ?? "updated_at";
    let query = fromTable(table)
      .select("*")
      .order(cursorColumn, { ascending: true })
      .limit(PULL_BATCH_SIZE);

    if (watermark) {
      query = query.gt(cursorColumn, watermark);
    }

    const { data, error } = await query;
    if (error) throw new Error(`Pull failed for ${table}: ${error.message}`);

    // Supabase's select("*") type inference can't resolve a concrete row shape
    // against a table name that's only known at runtime (fromTable's cast above) —
    // this is the one place that gets asserted back to the shape it actually is.
    const rows = (data ?? []) as unknown as Record<string, unknown>[];
    // Rows keep the server's own column shape unchanged — applyPulledRows writes
    // them straight into a local table whose columns match those exactly, so no
    // synthetic field gets tacked on here. The watermark is computed directly from
    // whichever real column is this table's cursor, then handed to the engine
    // as-is; nextWatermarkFromRows leaves an already-provided value alone when the
    // rows themselves don't carry a `recorded_at` field to compare against it.
    const lastRow = rows.at(-1) as Record<string, unknown> | undefined;
    const nextWatermark = lastRow ? (lastRow[cursorColumn] as string) : null;

    return { table, rows, nextWatermark };
  },
};
