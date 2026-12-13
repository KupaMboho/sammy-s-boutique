import { useCallback, useEffect, useState } from "react";
import { getDb } from "../db";
import { useSyncStatus } from "../sync/SyncProvider";
import { useThisDevice } from "../useThisDevice";

export interface HirePolicyRow {
  id: string;
  hire_period_days: number;
  grace_period_days: number;
  late_fee_cents_per_day: number;
  default_deposit_cents: number;
}

/**
 * The policy in force right now — the most recently effective row (ADR-007:
 * insert-only, resolved by effective_from, never edited in place). `null` means
 * no manager has set one on this device yet; callers must block hire checkout on
 * that rather than guessing a period (CLAUDE.md rule 2).
 */
export function useHirePolicy(): { policy: HirePolicyRow | null; loading: boolean; error: string | null } {
  const device = useThisDevice();
  const storeId = device?.storeId ?? null;
  const [policy, setPolicy] = useState<HirePolicyRow | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  /** Always resolves loading to false, even on failure — a getDb() throw used
   * to leave HireDetailsModal stuck on "Loading..." forever. On error, policy
   * stays null, which HireDetailsModal already treats as "not configured" and
   * blocks hire checkout on — the safe, fail-closed behaviour either way. */
  const reload = useCallback(async () => {
    if (storeId === null) {
      setPolicy(null);
      setLoading(false);
      return;
    }
    try {
      const db = await getDb();
      // Scoped to this branch, as defence in depth rather than a live fix.
      //
      // RLS already stops a device pulling another branch's policy — verified
      // against the database, no table returns a foreign row to a device
      // session. What it does not stop is history: a pull never deletes, so a
      // tablet re-provisioned to a different shop keeps the old branch's rows,
      // and the newest row anywhere would win. A hire charged another shop's
      // deposit is not worth leaving to the tablet never moving.
      const row = await db.getFirstAsync<HirePolicyRow>(
        `select id, hire_period_days, grace_period_days, late_fee_cents_per_day, default_deposit_cents
         from hire_policies where store_id = $storeId
         order by effective_from desc limit 1`,
        { $storeId: storeId },
      );
      setPolicy(row ?? null);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not load the hire policy");
    } finally {
      setLoading(false);
    }
  }, [storeId]);

  const { lastSyncedAt } = useSyncStatus();

  useEffect(() => {
    void reload();
  }, [reload, lastSyncedAt]);

  return { policy, loading, error };
}
