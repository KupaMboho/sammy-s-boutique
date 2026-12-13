/**
 * Types for the hand-rolled outbox sync engine (DECISIONS.md ADR-001, ADR-004).
 * Kept from the EBC Gowns POS; the table registry is Sammy's (docs/PLAN.md §4).
 */

/**
 * Every table this device may push. All of Sammy's tables sync: the phone and the
 * tablet are both full copies of the business (docs/PLAN.md §4).
 *
 * Insert-only ledgers (stock_movements, payments, sale_lines, refunds, refund_lines,
 * purchase_lines, cash_ups) are pushed with ON CONFLICT (id) DO NOTHING, so two
 * devices' rows simply union. Mutable reference rows (products, customers, ...) are
 * last-write-wins on updated_at, decided by the server.
 */
export type SyncTable =
  | "settings"
  | "fx_rates"
  | "categories"
  | "products"
  | "price_rules"
  | "suppliers"
  | "customers"
  | "purchases"
  | "purchase_lines"
  | "sales"
  | "sale_lines"
  | "payments"
  | "refunds"
  | "refund_lines"
  | "stock_movements"
  | "expenses"
  | "cash_ups";

/** How the server resolves a push for this table (PLAN.md §4). */
export type ConflictRule = "insert_only" | "last_write_wins" | "forward_status_only";

export const TABLE_CONFLICT_RULE: Record<SyncTable, ConflictRule> = {
  settings: "last_write_wins",
  fx_rates: "insert_only",
  categories: "last_write_wins",
  products: "last_write_wins",
  price_rules: "last_write_wins",
  suppliers: "last_write_wins",
  customers: "last_write_wins",
  purchases: "forward_status_only",
  purchase_lines: "insert_only",
  sales: "forward_status_only",
  sale_lines: "insert_only",
  payments: "insert_only",
  refunds: "insert_only",
  refund_lines: "insert_only",
  stock_movements: "insert_only",
  expenses: "last_write_wins",
  cash_ups: "insert_only",
};

/**
 * `batch` is one atomic multi-row write — a whole cart (header + lines +
 * payments + stock movements) pushed in a single request so the server's deferred
 * total-validation trigger sees it complete (ADR-012). Its payload is
 * `{ mutations: BatchedWrite[] }` rather than a single row's columns, and
 * `table`/`rowId` name the bundle's anchor row (the transaction) purely so the
 * outbox stays inspectable and ordered like any other entry.
 */
export type MutationOp = "insert" | "update" | "batch";

/** One row inside a `batch` mutation's payload, applied in array order. */
export interface BatchedWrite {
  readonly table: SyncTable;
  readonly payload: Record<string, unknown>;
}

/**
 * One row-level write waiting to leave the device. `insert` mutations are inherently
 * idempotent (the id is already fixed, so a retried push after a lost ack is just a
 * duplicate no-op on the server via ON CONFLICT DO NOTHING). `update` mutations are
 * used only for the small set of mutable tables (shifts, customers) — safe here only
 * because of the single-device assumption above.
 */
export interface Mutation {
  readonly id: string;
  readonly table: SyncTable;
  readonly op: MutationOp;
  /** The row's own primary key — not this mutation's id. */
  readonly rowId: string;
  readonly payload: Record<string, unknown>;
  readonly createdAt: string;
  readonly attempts: number;
  readonly lastAttemptAt: string | null;
  readonly lastError: string | null;
  /** Set on failure via computeBackoffMs; null means "due now." */
  readonly nextRetryAt: string | null;
}

export type MutationStatus = "pending" | "syncing" | "synced" | "failed";

export interface QueuedMutation extends Mutation {
  readonly status: MutationStatus;
}

/**
 * "full" pulls every row on every sync. Sammy's whole business is small enough
 * (tens of products, thousands of sales a year) that every table is "full": a
 * reinstall or a second device must end up with the complete history, because the
 * dashboard reads all of it. "never" exists for future server-only tables.
 *
 * Order matters: reference tables come first so rows that point at them resolve.
 */
export type SyncScope = "full" | "never";

export const TABLE_SYNC_SCOPE: Record<string, SyncScope> = {
  settings: "full",
  fx_rates: "full",
  categories: "full",
  products: "full",
  price_rules: "full",
  suppliers: "full",
  customers: "full",
  purchases: "full",
  purchase_lines: "full",
  sales: "full",
  sale_lines: "full",
  payments: "full",
  refunds: "full",
  refund_lines: "full",
  stock_movements: "full",
  expenses: "full",
  cash_ups: "full",
};

export interface PullResult {
  readonly table: string;
  readonly rows: readonly Record<string, unknown>[];
  /** The watermark to persist if this pull is applied — the max recorded_at seen. */
  readonly nextWatermark: string | null;
}

export type SyncPhase = "idle" | "syncing" | "offline";

export interface SyncStatus {
  readonly phase: SyncPhase;
  readonly pendingCount: number;
  /** Retry budget exhausted — needs a human to look, not just more waiting. */
  readonly failedCount: number;
  readonly lastSyncedAt: string | null;
  readonly lastError: string | null;
}
