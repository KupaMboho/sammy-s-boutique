import { getDb } from "../db";

export interface FailedMutation {
  readonly id: string;
  readonly table: string;
  readonly op: string;
  readonly attempts: number;
  readonly lastError: string | null;
  readonly lastAttemptAt: string | null;
}

interface FailedMutationRow {
  id: string;
  table: string;
  op: string;
  attempts: number;
  last_error: string | null;
  last_attempt_at: string | null;
}

/**
 * Mutations that exhausted their automatic retry budget (packages/sync's
 * markFailed) — the outbox stops retrying them and leaves them for a human to
 * look at (BRIEF §5.2). Mostly read-only: a genuinely failed mutation (e.g. a
 * Postgres rejection of malformed data) needs a person to understand *why*
 * before retrying, not a button that just resubmits the same bad payload —
 * see `isLikelyTransient` below for the one case a manual retry is offered.
 */
export async function loadFailedMutations(): Promise<readonly FailedMutation[]> {
  const db = await getDb();
  const rows = await db.getAllAsync<FailedMutationRow>(
    `select id, "table", op, attempts, last_error, last_attempt_at from _outbox where status = 'failed' order by last_attempt_at desc`,
  );
  return rows.map((row) => ({
    id: row.id,
    table: row.table,
    op: row.op,
    attempts: row.attempts,
    lastError: row.last_error,
    lastAttemptAt: row.last_attempt_at,
  }));
}

/**
 * True only for errors that look like the *request itself* never reached the
 * server — a real network outage, not a rejection of the data. This is the
 * literal string a fetch-based client throws when a request can't complete
 * at all (DNS, TLS, connection refused/timeout), as opposed to a Postgres/
 * PostgREST error response (which would carry a specific constraint/column
 * message instead). Only this case is safe to retry blindly — a genuine data
 * problem would just fail identically again, which is exactly what the
 * read-only design above is protecting against.
 */
export function isLikelyTransient(lastError: string | null): boolean {
  if (!lastError) return false;
  const text = lastError.toLowerCase();
  return text.includes("network request failed") || text.includes("network error") || text.includes("failed to fetch");
}

/**
 * Gives one stuck mutation a fresh retry budget — only meant to be offered
 * for `isLikelyTransient` errors (see above). Resets attempts to 0 rather
 * than just flipping status back to pending, so a still-flaky network gets
 * the full 10-attempt/30s-capped backoff again instead of failing permanently
 * on the very next push.
 */
/**
 * Drops a stuck mutation from the outbox for good.
 *
 * Needed because not every failure is retryable: a cart queued before ADR-012
 * is a set of individual row pushes whose header can only ever be validated
 * alone and rejected, so retrying it forever is pointless noise. The local
 * rows stay exactly where they are — this only stops trying to send them, and
 * says so plainly in the UI rather than pretending the data was sent.
 */
export async function discardFailedMutation(id: string): Promise<void> {
  const db = await getDb();
  await db.runAsync(`delete from _outbox where id = $id and status = 'failed'`, { $id: id });
}

export async function retryFailedMutation(id: string): Promise<void> {
  const db = await getDb();
  await db.runAsync(
    `update _outbox set status = 'pending', attempts = 0, next_retry_at = null, last_error = null where id = $id`,
    { $id: id },
  );
}
