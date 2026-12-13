/**
 * Retry/backoff for a failed push. Exponential with a cap and jitter — the cap
 * matters more here than usual: a cashier mid-queue during graduation season needs
 * the outbox retrying every ~30s once the network is flaky, not backing off to
 * minutes because one push failed early in the shift.
 */

const BASE_DELAY_MS = 1_000;
const MAX_DELAY_MS = 30_000;
const JITTER_RATIO = 0.2;

/**
 * `random` is injected so this is deterministic in tests — the only reason this
 * function takes a parameter instead of just calling Math.random() itself.
 */
export function computeBackoffMs(attempts: number, random: () => number = Math.random): number {
  if (!Number.isInteger(attempts) || attempts < 0) {
    throw new RangeError(`attempts must be a non-negative integer, got ${attempts}`);
  }
  const exponential = BASE_DELAY_MS * 2 ** attempts;
  const capped = Math.min(exponential, MAX_DELAY_MS);
  const jitter = capped * JITTER_RATIO * (random() * 2 - 1);
  return Math.max(0, Math.round(capped + jitter));
}

/** After this many failed attempts, stop retrying automatically and surface it as a stuck mutation. */
export const MAX_AUTOMATIC_ATTEMPTS = 10;

export function hasExceededRetryBudget(attempts: number): boolean {
  return attempts >= MAX_AUTOMATIC_ATTEMPTS;
}
