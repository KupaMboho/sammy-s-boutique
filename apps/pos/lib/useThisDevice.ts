import { useEffect, useState } from "react";
import { getDb } from "./db";
import { useDeviceAuth } from "./deviceAuth";
import { useSyncStatus } from "./sync/SyncProvider";

export interface ThisDevice {
  readonly id: string;
  readonly storeId: string;
  readonly deviceCode: string;
}

/** Resolves this tablet's own `devices` row via its auth session — needs the first sync pull to land. */
export function useThisDevice(): ThisDevice | null {
  const { session } = useDeviceAuth();
  const { lastSyncedAt } = useSyncStatus();
  const [device, setDevice] = useState<ThisDevice | null>(null);

  useEffect(() => {
    if (!session) return;
    let cancelled = false;
    void (async () => {
      const db = await getDb();
      const row = await db.getFirstAsync<{ id: string; store_id: string; device_code: string }>(
        `select id, store_id, device_code from devices where auth_user_id = $authUserId`,
        { $authUserId: session.user.id },
      );
      if (!cancelled && row) {
        setDevice({ id: row.id, storeId: row.store_id, deviceCode: row.device_code });
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [session, lastSyncedAt]);

  return device;
}
