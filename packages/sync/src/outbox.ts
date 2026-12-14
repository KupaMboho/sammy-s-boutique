/**
 * Pure state transitions for one queued mutation. No I/O, no timers — the engine
 * (engine.ts) owns the loop; this owns what a state transition actually means, so
 * it's testable without a fake clock driving a real setTimeout anywhere.
 */

import { computeBackoffMs, hasExceededRetryBudget } from "./backoff";
import type { Mutation, MutationOp, MutationStatus, QueuedMutation, SyncTable } from "./types";

export interface CreateMutationInput {
  readonly id: string;
  readonly table: SyncTable;
  readonly op: MutationOp;
  readonly rowId: string;
  readonly payload: Record<string, unknown>;
  readonly now: string;
}

/** A fresh mutation, as it goes into the outbox the moment a local write happens. */
export function createMutation(input: CreateMutationInput): Mutation {
  return {
    id: input.id,
    table: input.table,
    op: input.op,
    rowId: input.rowId,
    payload: input.payload,
    createdAt: input.now,
    attempts: 0,
    lastAttemptAt: null,
    lastError: null,
    nextRetryAt: null,
  };
}

export function markSyncing(mutation: Mutation): QueuedMutation {
  return { ...mutation, status: "syncing" };
}

export function markSynced(mutation: Mutation): QueuedMutation {
  return { ...mutation, status: "synced", lastError: null, nextRetryAt: null };
}

export interface MarkFailedResult {
  readonly mutation: QueuedMutation;
  readonly exhausted: boolean;
}

/**
 * A push failed. Bumps the attempt count, records the error, and schedules the
 * next retry via exponential backoff — unless the retry budget is exhausted, in
 * which case the mutation is left `failed` for a human to look at (BRIEF §5.2's
 * sync status indicator needs to be able to say "this one's stuck," not retry
 * silently forever).
 */
export function markFailed(
  mutation: Mutation,
  error: string,
  now: string,
  random?: () => number,
): MarkFailedResult {
  const attempts = mutation.attempts + 1;
  const exhausted = hasExceededRetryBudget(attempts);
  const nextRetryAt = exhausted
    ? null
    : new Date(Date.parse(now) + computeBackoffMs(attempts, random)).toISOString();

  return {
    mutation: {
      ...mutation,
      attempts,
      lastAttemptAt: now,
      lastError: error,
      nextRetryAt,
      status: exhausted ? "failed" : "pending",
    },
    exhausted,
  };
}

/**
 * A mutation left `syncing` by a crash, reload or force-quit mid-push. Nothing
 * can legitimately be in flight at the *start* of a cycle (the caller never
 * overlaps two cycles, and a fresh JS runtime has no in-flight requests), so a
 * `syncing` row at that point is always an orphan from a previous run.
 *
 * Without this it is a permanent zombie: `selectDueMutations` only ever picks
 * `pending`, so it is never retried again, while `pendingCount` still counts
 * it — a "3 pending" that never drains and never surfaces as failed either.
 */
export function reclaimSyncing(mutation: QueuedMutation): QueuedMutation {
  return mutation.status === "syncing" ? { ...mutation, status: "pending" } : mutation;
}

/**
 * What the outbox drain loop should actually attempt right now, in outbox order.
 *
 * A row's changes must reach the server in the order they were made: an update
 * pushed before its row's insert finds nothing to update, and two updates out of
 * order would leave the older one standing. So once one of a row's mutations is
 * held back (waiting out its backoff, or failed and waiting for a person), every
 * later mutation for that row waits too.
 */
export function selectDueMutations(
  mutations: readonly QueuedMutation[],
  now: string,
): readonly QueuedMutation[] {
  const nowMs = Date.parse(now);
  const blocked = new Set<string>();
  const due: QueuedMutation[] = [];
  for (const mutation of mutations) {
    if (mutation.status === "synced") continue;
    const key = `${mutation.table}:${mutation.rowId}`;
    const ready =
      !blocked.has(key) &&
      mutation.status === "pending" &&
      (mutation.nextRetryAt === null || Date.parse(mutation.nextRetryAt) <= nowMs);
    if (ready) due.push(mutation);
    else blocked.add(key);
  }
  return due;
}

export function pendingCount(mutations: readonly QueuedMutation[]): number {
  return mutations.filter(
    (mutation) => mutation.status === "pending" || mutation.status === "syncing",
  ).length;
}

/** Retry budget exhausted (markFailed's `exhausted: true`) — needs a human, not a timer. */
export function failedCount(mutations: readonly QueuedMutation[]): number {
  return mutations.filter((mutation) => mutation.status === "failed").length;
}

export function isStatus(status: MutationStatus) {
  return (mutation: QueuedMutation) => mutation.status === status;
}
