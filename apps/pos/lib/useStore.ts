import { useEffect, useState } from "react";
import { getDb } from "./db";
import { useThisDevice } from "./useThisDevice";
import { useSyncStatus } from "./sync/SyncProvider";

export interface StoreRow {
  id: string;
  trading_name: string;
  is_vat_registered: number;
  vat_rate_bp: number;
  address_line1: string | null;
  address_line2: string | null;
  city: string | null;
  postal_code: string | null;
  phone_mobile: string | null;
  phone_landline: string | null;
  email: string | null;
  website: string | null;
  receipt_footer: string | null;
  logo_data_uri: string | null;
  registration_number: string | null;
  vat_number: string | null;
}

/**
 * This device's own branch — whose name, address and VAT number head every
 * receipt it prints.
 *
 * Filtered by the device's store id, not `limit 1`. It was `limit 1` while a
 * tablet could only ever hold its own branch; then stores_select was widened so
 * a till could pick a transfer destination, and the local table began holding
 * all four. An unordered `limit 1` would have put an arbitrary branch's name and
 * VAT number on every receipt — including ones handed to customers.
 */
export function useStore(): StoreRow | null {
  const [store, setStore] = useState<StoreRow | null>(null);
  const { lastSyncedAt } = useSyncStatus();
  const device = useThisDevice();
  const storeId = device?.storeId ?? null;

  useEffect(() => {
    if (storeId === null) {
      setStore(null);
      return;
    }
    let cancelled = false;
    void (async () => {
      const db = await getDb();
      const row = await db.getFirstAsync<StoreRow>(`select * from stores where id = $id`, { $id: storeId });
      if (!cancelled) setStore(row);
    })();
    return () => {
      cancelled = true;
    };
  }, [lastSyncedAt, storeId]);

  return store;
}
