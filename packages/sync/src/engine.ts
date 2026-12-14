/**
 * The sync cycle: drain the outbox, then pull what's new. Pure orchestration against
 * injected adapters — no Supabase client, no SQLite, no timers imported here, which
 * is what makes this unit-testable without a device (BRIEF §5.1's charter for this
 * package) and is the whole reason ADR-001 called this "the tractable version of the
 * problem": ordering and retry logic can be verified deterministically, and the only
 * thing that changes when this runs for real is which adapters get passed in.
 */

import {
  failedCount,
  markFailed,
  markSynced,
  markSyncing,
  pendingCount,
  reclaimSyncing,
  selectDueMutations,
} from "./outbox";
import { advanceWatermark, getWatermark } from "./watermark";
import type { WatermarkStore } from "./watermark";
import { TABLE_SYNC_SCOPE } from "./types";
import type { PullResult, QueuedMutation, SyncStatus } from "./types";

export type PushOutcome = { readonly ok: true } | { readonly ok: false; readonly error: string };

export interface RemoteClient {
  isOnline(): Promise<boolean>;
  /**
   * Pushes several mutations in one request, applied by the server in order. Returns
   * one outcome per mutation, in the same order. Throws only when the request itself
   * failed (no answer), in which case nothing is known to have been applied.
   */
  push(mutations: readonly QueuedMutation[]): Promise<readonly PushOutcome[]>;
  pull(table: string, watermark: string | null): Promise<PullResult>;
  /**
   * Optional: which tables have rows after the given watermarks. One cheap request
   * instead of one per table when nothing has changed, which matters on prepaid
   * mobile data.
   */
  changedTables?(watermarks: WatermarkStore, tables: readonly string[]): Promise<readonly string[]>;
}

export interface LocalStore {
  /** Every mutation not yet synced, in the order they were written. */
  getQueuedMutations(): Promise<readonly QueuedMutation[]>;
  saveMutation(mutation: QueuedMutation): Promise<void>;
  getWatermarks(): Promise<WatermarkStore>;
  saveWatermark(table: string, value: string): Promise<void>;
  /** Writes pulled rows into the local read model (e.g. SQLite tables mirroring the server). */
  applyPulledRows(table: string, rows: readonly Record<string, unknown>[]): Promise<void>;
}

export interface SyncCycleOptions {
  readonly now?: () => string;
  readonly random?: () => number;
  /** Tables to pull this cycle. Defaults to every table with a scope other than "never". */
  readonly pullTables?: readonly string[];
  /** Mutations per push request. */
  readonly pushBatchSize?: number;
  /** Most pages pulled per table in one cycle; the next cycle carries on. */
  readonly maxPagesPerTable?: number;
}

const DEFAULT_NOW = () => new Date().toISOString();
const DEFAULT_PUSH_BATCH = 100;
const DEFAULT_MAX_PAGES = 40;

export function syncableTables(): readonly string[] {
  return Object.entries(TABLE_SYNC_SCOPE)
    .filter(([, scope]) => scope !== "never")
    .map(([table]) => table);
}

function errorMessage(error: unknown, fallback: string): string {
  return error instanceof Error && error.message ? error.message : fallback;
}

/**
 * Runs one full cycle: push everything due, then pull everything in scope. Returns
 * the resulting status rather than throwing — a partial failure (some mutations
 * still pending, one table's pull failed) is a normal outcome here, not an
 * exception, because "the network is unreliable" is the entire premise of this
 * package (CLAUDE.md rule 9: offline is a first-class state).
 */
export async function runSyncCycle(
  remote: RemoteClient,
  local: LocalStore,
  options: SyncCycleOptions = {},
): Promise<SyncStatus> {
  const now = options.now ?? DEFAULT_NOW;
  const random = options.random;
  const batchSize = Math.max(1, options.pushBatchSize ?? DEFAULT_PUSH_BATCH);
  const maxPages = Math.max(1, options.maxPagesPerTable ?? DEFAULT_MAX_PAGES);

  const online = await remote.isOnline();
  if (!online) {
    const queued = await local.getQueuedMutations();
    return {
      phase: "offline",
      pendingCount: pendingCount(queued),
      failedCount: failedCount(queued),
      lastSyncedAt: null,
      lastError: null,
    };
  }

  let lastError: string | null = null;

  // 1. Drain the outbox — in order, so a sale header pushes before its lines
  //    and payments if they were queued in the same local write.
  //
  //    First reclaim anything a previous run left mid-push: the app being
  //    reloaded or force-quit between markSyncing and the push resolving
  //    strands that mutation in `syncing`, where selectDueMutations will never
  //    pick it up again but pendingCount still counts it. See reclaimSyncing.
  const raw = await local.getQueuedMutations();
  const queued: QueuedMutation[] = [];
  for (const mutation of raw) {
    const reclaimed = reclaimSyncing(mutation);
    if (reclaimed !== mutation) await local.saveMutation(reclaimed);
    queued.push(reclaimed);
  }
  const due = selectDueMutations(queued, now());

  let connectionLost = false;
  for (let start = 0; start < due.length && !connectionLost; start += batchSize) {
    const batch = due.slice(start, start + batchSize);
    for (const mutation of batch) await local.saveMutation(markSyncing(mutation));

    let outcomes: readonly PushOutcome[];
    try {
      outcomes = await remote.push(batch);
    } catch (error) {
      // No answer: the batch may or may not have landed. Inserts are idempotent
      // and updates carry their own updated_at, so a retry is always safe.
      const message = errorMessage(error, "Could not reach the server");
      outcomes = batch.map(() => ({ ok: false, error: message }));
      connectionLost = true;
    }

    // A row whose earlier change failed in this batch must not have its later
    // change marked as done out of order; the server applied them in order, so
    // the later one failed too and simply follows the same path.
    for (let i = 0; i < batch.length; i++) {
      const mutation = batch[i]!;
      const outcome: PushOutcome = outcomes[i] ?? { ok: false, error: "No answer for this change" };
      if (outcome.ok) {
        await local.saveMutation(markSynced(mutation));
      } else {
        const { mutation: failed } = markFailed(mutation, outcome.error, now(), random);
        await local.saveMutation(failed);
        lastError = outcome.error;
      }
    }
  }

  if (connectionLost) {
    const finalQueue = await local.getQueuedMutations();
    return {
      phase: "idle",
      pendingCount: pendingCount(finalQueue),
      failedCount: failedCount(finalQueue),
      lastSyncedAt: null,
      lastError,
    };
  }

  // 2. Pull what's new, table by table, advancing each table's own watermark.
  let tables = options.pullTables ?? syncableTables();
  let watermarks = await local.getWatermarks();

  if (remote.changedTables) {
    try {
      const changed = new Set(await remote.changedTables(watermarks, tables));
      tables = tables.filter((table) => changed.has(table));
    } catch (error) {
      // Fall back to asking every table: slower, but still correct.
      lastError = errorMessage(error, "Could not check what changed");
    }
  }

  /**
   * Give up on the cycle once the connection is clearly gone.
   *
   * Tables are pulled one at a time, and every request carries a deadline. On a
   * connection that is up enough to answer the first call but too weak to carry
   * on, working through every table costs minutes, with the indicator reading
   * "Syncing" while nothing syncs.
   *
   * Three consecutive failures is the connection, not the table. Stopping
   * costs nothing: watermarks advance per page, so the next cycle resumes
   * where this one stopped rather than starting again.
   */
  const CONSECUTIVE_FAILURES_BEFORE_GIVING_UP = 3;
  let consecutiveFailures = 0;
  let pullComplete = true;

  for (const table of tables) {
    if (consecutiveFailures >= CONSECUTIVE_FAILURES_BEFORE_GIVING_UP) {
      lastError = `Connection lost — stopped before ${table}. The next sync resumes from here.`;
      pullComplete = false;
      break;
    }
    try {
      for (let page = 0; page < maxPages; page++) {
        const watermark = getWatermark(watermarks, table);
        const result = await remote.pull(table, watermark);
        if (result.rows.length > 0) {
          await local.applyPulledRows(table, result.rows);
        }
        const next = result.nextWatermark;
        if (next !== null && next !== watermark) {
          await local.saveWatermark(table, next);
          watermarks = advanceWatermark(watermarks, table, next);
        }
        if (!result.hasMore || next === null || next === watermark) break;
        if (page === maxPages - 1) pullComplete = false;
      }
      consecutiveFailures = 0;
    } catch (error) {
      consecutiveFailures += 1;
      pullComplete = false;
      lastError = errorMessage(error, `Pull failed for ${table}`);
    }
  }

  const finalQueue = await local.getQueuedMutations();
  return {
    phase: "idle",
    pendingCount: pendingCount(finalQueue),
    failedCount: failedCount(finalQueue),
    // A backup only counts as done when everything due went up and every table
    // came down; a half cycle must not reset "last backed up".
    lastSyncedAt: lastError === null && pullComplete ? now() : null,
    lastError,
  };
}
