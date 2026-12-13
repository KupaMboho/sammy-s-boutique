import { useCallback, useEffect, useState } from "react";
import { getDb } from "../db";
import { useSyncStatus } from "../sync/SyncProvider";
import { useThisDevice } from "../useThisDevice";

export interface LayBuyPolicyRow {
  id: string;
  term_days: number;
  /** Null means no minimum has been set — not that the minimum is zero. */
  minimum_deposit_cents: number | null;
}

/**
 * The lay-buy terms in force at this branch, or null.
 *
 * Null means no manager has set them here yet, and the caller must block
 * starting a lay-buy on that rather than guessing a term — the same treatment
 * a hire gets, for the same reason (Hard Rule 2). Three months is what the
 * owner said, but saying it and a branch having agreed it are different things,
 * and a lay-buy is a promise about a date.
 *
 * Scoped to this device's own branch. RLS already stops a tablet pulling
 * another branch's policy; this is the defence against a re-provisioned tablet
 * keeping the old branch's rows, since a pull never deletes.
 */
export function useLayBuyPolicy(): { policy: LayBuyPolicyRow | null; loading: boolean; error: string | null } {
  const device = useThisDevice();
  const storeId = device?.storeId ?? null;
  const [policy, setPolicy] = useState<LayBuyPolicyRow | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const reload = useCallback(async () => {
    if (storeId === null) {
      setPolicy(null);
      setLoading(false);
      return;
    }
    try {
      const db = await getDb();
      const row = await db.getFirstAsync<LayBuyPolicyRow>(
        `select id, term_days, minimum_deposit_cents
         from lay_buy_policies where store_id = $storeId
         order by effective_from desc limit 1`,
        { $storeId: storeId },
      );
      setPolicy(row ?? null);
      setError(null);
    } catch (err) {
      // Resolve loading either way: a getDb() throw leaving the screen on
      // "Loading..." for ever is how the hire policy screen once hung.
      setError(err instanceof Error ? err.message : "Could not load the lay-buy terms");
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
