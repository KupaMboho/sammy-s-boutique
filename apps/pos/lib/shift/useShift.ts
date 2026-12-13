import { useCallback, useEffect, useState } from "react";
import { computeExpectedCash, computeShiftVariance } from "@sammys/core";
import { getDb } from "../db";
import { writeLocal } from "../sync/writeLocal";
import { useSyncStatus } from "../sync/SyncProvider";
import { useThisDevice } from "../useThisDevice";

export interface ShiftRow {
  id: string;
  store_id: string;
  device_id: string;
  opened_by_staff_id: string;
  status: string;
  opening_float_cents: number;
  opened_at: string;
}

export function useShift(staffId: string | null) {
  const device = useThisDevice();
  const { lastSyncedAt } = useSyncStatus();
  const [shift, setShift] = useState<ShiftRow | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  /** Always resolves loading to false, even on failure — a getDb() throw here
   * used to leave the sell screen blank forever (index.tsx blocks on `loading`
   * before rendering anything). */
  const reload = useCallback(async () => {
    if (!device) {
      setLoading(false);
      return;
    }
    try {
      const db = await getDb();
      const row = await db.getFirstAsync<ShiftRow>(
        `select * from shifts where device_id = $deviceId and status = 'open' order by opened_at desc limit 1`,
        { $deviceId: device.id },
      );
      setShift(row);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not load shift status");
    } finally {
      setLoading(false);
    }
  }, [device]);

  useEffect(() => {
    void reload();
  }, [reload, lastSyncedAt]);

  const openShift = useCallback(
    async (openingFloatCents: number) => {
      if (!device || !staffId) throw new Error("Device or staff not ready");

      const now = new Date().toISOString();
      await writeLocal("shifts", "insert", {
        store_id: device.storeId,
        device_id: device.id,
        opened_by_staff_id: staffId,
        status: "open",
        opening_float_cents: openingFloatCents,
        opened_at: now,
        recorded_at: now,
      });
      await reload();
    },
    [device, staffId, reload],
  );

  /**
   * Blind count: `countedCents` must already be captured from the cashier before
   * this runs — the caller reveals `expectedCents` only after that happens, this
   * function does not enforce ordering itself (it's a UI-flow guarantee, not a
   * data one).
   */
  const closeShift = useCallback(
    async (countedCents: number) => {
      if (!shift) throw new Error("No open shift to close");
      const db = await getDb();

      const [cashSales, cashOnAccount, cashRefunds, cashMovements] = await Promise.all([
        db.getFirstAsync<{ total: number }>(
          `select coalesce(sum(p.amount_cents), 0) as total
           from payments p join transactions t on t.id = p.transaction_id
           where t.shift_id = $shiftId and p.method = 'cash' and p.direction = 'in' and t.type != 'void'`,
          { $shiftId: shift.id },
        ),
        // Money taken against an order at this till. In the drawer, so the
        // count has to expect it — and kept apart from sales, because the goods
        // have not left and the money is held rather than earned.
        db.getFirstAsync<{ total: number }>(
          `select coalesce(sum(amount_cents), 0) as total
           from account_payments
           where shift_id = $shiftId and method = 'cash'`,
          { $shiftId: shift.id },
        ),
        db.getFirstAsync<{ total: number }>(
          `select coalesce(sum(p.amount_cents), 0) as total
           from payments p join transactions t on t.id = p.transaction_id
           where t.shift_id = $shiftId and p.method = 'cash' and t.type = 'refund'`,
          { $shiftId: shift.id },
        ),
        db.getFirstAsync<{ pickups: number; payouts: number }>(
          `select
             coalesce(sum(case when kind = 'pickup' then amount_cents else 0 end), 0) as pickups,
             coalesce(sum(case when kind in ('payout', 'petty_cash') then amount_cents else 0 end), 0) as payouts
           from cash_movements where shift_id = $shiftId`,
          { $shiftId: shift.id },
        ),
      ]);

      const expectedCents = computeExpectedCash({
        openingFloatCents: shift.opening_float_cents,
        cashSalesCents: cashSales?.total ?? 0,
        cashOnAccountCents: cashOnAccount?.total ?? 0,
        cashRefundsCents: cashRefunds?.total ?? 0,
        cashPickupsCents: cashMovements?.pickups ?? 0,
        cashPayoutsCents: cashMovements?.payouts ?? 0,
      });
      const variance = computeShiftVariance(expectedCents, countedCents);

      await writeLocal("shifts", "update", {
        id: shift.id,
        status: "closed",
        counted_cash_cents: countedCents,
        expected_cash_cents: expectedCents,
        closed_by_staff_id: staffId,
        closed_at: new Date().toISOString(),
      });
      await reload();
      return variance;
    },
    [shift, staffId, reload],
  );

  return { shift, loading, error, openShift, closeShift };
}
