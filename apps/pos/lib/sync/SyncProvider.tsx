import { type ReactNode, createContext, useCallback, useContext, useEffect, useRef, useState } from "react";
import NetInfo from "@react-native-community/netinfo";
import { runSyncCycle } from "@sammys/sync";
import type { SyncStatus } from "@sammys/sync";
import { sqliteLocalStore } from "./localStore";
import { supabaseRemoteClient } from "./remoteClient";

const SYNC_INTERVAL_MS = 20_000;

const IDLE_STATUS: SyncStatus = { phase: "idle", pendingCount: 0, failedCount: 0, lastSyncedAt: null, lastError: null };

const SyncContext = createContext<SyncStatus>(IDLE_STATUS);

/**
 * Runs the sync cycle on a timer and immediately whenever the device reconnects —
 * a cashier who's been offline for ten minutes shouldn't have to wait 20s after the
 * network comes back for the queue to start draining. The persistent status this
 * exposes is what BRIEF §5.2 means by "a cashier must always be able to answer
 * 'did that sale save?'" — SyncStatusIndicator renders it, this hook is what keeps
 * it true.
 */
export function SyncProvider({ children }: { children: ReactNode }) {
  const [status, setStatus] = useState<SyncStatus>(IDLE_STATUS);
  const runningRef = useRef(false);

  const sync = useCallback(async () => {
    if (runningRef.current) return; // never overlap two cycles
    runningRef.current = true;
    setStatus((prev) => ({ ...prev, phase: "syncing" }));
    try {
      const result = await runSyncCycle(supabaseRemoteClient, sqliteLocalStore);
      setStatus(result);
    } catch (error) {
      // runSyncCycle itself doesn't throw in normal operation (per-table/per-
      // mutation errors are caught internally) — this is the backstop for
      // something more fundamental (e.g. isOnline() itself throwing), so the
      // indicator doesn't get stuck on "Syncing" forever.
      setStatus((prev) => ({
        ...prev,
        phase: "idle",
        lastError: error instanceof Error ? error.message : "Sync failed",
      }));
    } finally {
      runningRef.current = false;
    }
  }, []);

  useEffect(() => {
    void sync();
    const interval = setInterval(() => void sync(), SYNC_INTERVAL_MS);

    const unsubscribe = NetInfo.addEventListener((state) => {
      if (state.isConnected && state.isInternetReachable !== false) {
        void sync();
      }
    });

    return () => {
      clearInterval(interval);
      unsubscribe();
    };
  }, [sync]);

  return <SyncContext.Provider value={status}>{children}</SyncContext.Provider>;
}

export function useSyncStatus(): SyncStatus {
  return useContext(SyncContext);
}
