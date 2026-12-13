/**
 * Types for the hand-rolled outbox sync engine (DECISIONS.md ADR-001, ADR-005).
 *
 * The whole design leans on one fact: every table this engine pushes to is either
 * append-only with a client-generated UUIDv7 id (CLAUDE.md rule 8), or — for the
 * handful of genuinely mutable rows (a shift closing, a customer's phone number
 * being corrected) — owned by exactly one device at a time, because there is
 * exactly one tablet in this deployment (ADR-005). That second fact is what makes
 * "last write wins on conflict" a safe default here rather than a data-loss risk:
 * there is no second device to race against.
 */

/** Tables this engine is allowed to push local writes for. Deliberately not "any string". */
/**
 * Every table this device may push.
 *
 * Note this is deliberately *wider* than `apply_mutation_batch`'s server-side
 * allowlist, and the two must not be reconciled. That RPC exists so a cart's
 * rows commit together against the deferred totals trigger; only tables that
 * need that atomicity belong in it. The rest — `staff` for a PIN rehash,
 * `institutions` for a till-added "Other" entry — go through PostgREST as
 * single writes, where their own RLS policies are the check.
 *
 * Adding a table here does not grant it batch access, and widening the server
 * allowlist to match this union would hand the client atomic write access to
 * tables no flow needs it for.
 */
export type SyncTable =
  | "transactions"
  | "transaction_lines"
  | "payments"
  | "stock_movements"
  | "shifts"
  | "cash_movements"
  | "customers"
  // Pushed for exactly one field: `pin_hash`, when a PIN is transparently
  // re-hashed at the current work factor after a successful unlock (ADR-013).
  // It has to round-trip to the server rather than staying local, because
  // staff is pulled at "full" scope — a device-only rehash would be clobbered
  // by the next pull. `apply_store_rls('staff')` already permits a
  // store-scoped update, so this widens no server-side privilege.
  | "staff"
  | "hire_agreements"
  | "hire_lines"
  | "hire_returns"
  | "hire_return_line_events"
  | "deposit_ledger"
  | "reservations"
  | "reservation_lines"
  | "orders"
  | "order_lines"
  | "deliveries"
  | "account_payments"
  | "parked_sales"
  // Pushed for exactly one case: a cashier adding an institution from the
  // "Other" box at the till, flagged `is_custom` so the portal can review and
  // merge it. Institutions are otherwise admin-managed and pulled at "full"
  // scope. It has to round-trip rather than staying local, or the graduate's
  // institution would exist on one tablet and nowhere else — no price list
  // could reach it and no report would count them.
  | "institutions"
  | "audit_log";

/**
 * `batch` is one atomic multi-row write — a whole cart (header + lines +
 * payments + hire rows) pushed in a single request so the server's deferred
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
 * Sync rules from BRIEF §5.2 — not every table syncs the same way. "full" pulls
 * every row for the store on every sync; "scoped" pulls only what's operationally
 * relevant to a live counter (open agreements/orders, recent transactions);
 * "never" never leaves the server (reporting, audit).
 */
export type SyncScope = "full" | "scoped" | "never";

export const TABLE_SYNC_SCOPE: Record<string, SyncScope> = {
  products: "full",
  product_variants: "full",
  categories: "full",
  price_lists: "full",
  price_list_items: "full",
  stock_levels: "full",
  stores: "full",
  hire_policies: "full",
  lay_buy_policies: "full",
  // Where a customer pays. Pulled in full: a quotation is often produced on a
  // tablet with no connection, and one without banking details is one the
  // customer cannot act on.
  bank_accounts: "full",
  damage_fee_tiers: "full",
  staff: "full",
  devices: "full",
  settings: "full",
  institutions: "full",
  // Reference data behind pricing and the regalia lookup. All "full": a group
  // rate is a fact about the group, not about this branch, and the till has to
  // resolve a price with the network down.
  institution_price_groups: "full",
  price_list_scopes: "full",
  price_list_item_tiers: "full",
  faculties: "full",
  institution_regalia_specs: "full",
  hire_agreements: "scoped",
  hire_lines: "scoped",
  reservations: "scoped",
  reservation_lines: "scoped",
  orders: "scoped",
  order_lines: "scoped",
  deliveries: "scoped",
  customers: "scoped",
  shifts: "scoped",
  transactions: "scoped",
  transaction_lines: "scoped",
  // Pulled, not just pushed: the return record is the evidence in a dispute
  // months later, and a reinstall or a replacement tablet must not lose it.
  // Both local tables already mirror the server's columns exactly.
  hire_returns: "scoped",
  hire_return_line_events: "scoped",
  payments: "scoped",
  stock_movements: "scoped",
  audit_log: "never",
  deposit_ledger: "never",
  account_payments: "never",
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
