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
import { advanceWatermark, getWatermark, nextWatermarkFromRows } from "./watermark";
import type { WatermarkStore } from "./watermark";
import { TABLE_SYNC_SCOPE } from "./types";
import type { PullResult, QueuedMutation, SyncStatus } from "./types";

export type PushOutcome = { readonly ok: true } | { readonly ok: false; readonly error: string };

export interface RemoteClient {
  isOnline(): Promise<boolean>;
  push(mutation: QueuedMutation): Promise<PushOutcome>;
  pull(table: string, watermark: string | null): Promise<PullResult>;
}

export interface LocalStore {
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
}

const DEFAULT_NOW = () => new Date().toISOString();

function syncableTables(): readonly string[] {
  return Object.entries(TABLE_SYNC_SCOPE)
    .filter(([, scope]) => scope !== "never")
    .map(([table]) => table);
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

  // 1. Drain the outbox — in order, so a hire's transaction pushes before its
  //    hire_agreement if both were queued in the same local write.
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

  for (const mutation of due) {
    await local.saveMutation(markSyncing(mutation));
    const result = await remote.push(mutation);

    if (result.ok) {
      await local.saveMutation(markSynced(mutation));
    } else {
      const { mutation: failed } = markFailed(mutation, result.error, now(), random);
      await local.saveMutation(failed);
      lastError = result.error;
    }
  }

  // 2. Pull what's new, table by table, advancing each table's own watermark.
  const tables = options.pullTables ?? syncableTables();
  let watermarks = await local.getWatermarks();

  /**
   * Give up on the cycle once the connection is clearly gone.
   *
   * Tables are pulled one at a time, and every request now carries a
   * 30-second deadline. On a connection that is up enough for NetInfo to call
   * it online but too weak to answer, working through all thirty tables costs
   * a quarter of an hour — with the cycle guard held throughout, so the
   * indicator reads "Syncing" while nothing syncs.
   *
   * Three consecutive failures is the connection, not the table. Stopping
   * costs nothing: watermarks advance per table, so the next cycle resumes
   * where this one stopped rather than starting again.
   */
  const CONSECUTIVE_FAILURES_BEFORE_GIVING_UP = 3;
  let consecutiveFailures = 0;

  for (const table of tables) {
    if (consecutiveFailures >= CONSECUTIVE_FAILURES_BEFORE_GIVING_UP) {
      lastError = `Connection lost — stopped before ${table}. The next sync resumes from here.`;
      break;
    }
    const watermark = getWatermark(watermarks, table);
    try {
      const result = await remote.pull(table, watermark);
      consecutiveFailures = 0;
      if (result.rows.length > 0) {
        await local.applyPulledRows(table, result.rows);
      }
      const next = nextWatermarkFromRows(
        result.rows as readonly { recorded_at: string }[],
        result.nextWatermark ?? watermark,
      );
      if (next !== null && next !== watermark) {
        await local.saveWatermark(table, next);
        watermarks = advanceWatermark(watermarks, table, next);
      }
    } catch (error) {
      consecutiveFailures += 1;
      lastError = error instanceof Error ? error.message : `Pull failed for ${table}`;
    }
  }

  const finalQueue = await local.getQueuedMutations();
  return {
    phase: "idle",
    pendingCount: pendingCount(finalQueue),
    failedCount: failedCount(finalQueue),
    lastSyncedAt: now(),
    lastError,
  };
}
