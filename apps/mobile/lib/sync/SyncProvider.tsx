import { type FetchLike, runSyncCycle, supabaseRemote } from "@sammys/sync";
import {
  type ReactNode,
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { AppState } from "react-native";
import { useApp } from "../AppProvider";
import { transferImages } from "../products/imageFiles";
import { supabaseConfig } from "./config";
import {
  bindAccount,
  lastBackupAt as readLastBackupAt,
  outboxSummary,
  setLastBackupAt,
  sqliteLocalStore,
} from "./localStore";
import { SessionManager } from "./session";
import type { BackupPhase } from "./status";

interface SyncContextValue {
  readonly phase: BackupPhase;
  readonly email: string | null;
  readonly pending: number;
  readonly failed: number;
  readonly lastBackupAt: string | null;
  readonly lastError: string | null;
  /** Goes up each time a sync brings in rows from the other device. */
  readonly dataVersion: number;
  /** "needs_code" when the account has two-step sign-in on: call verifyCode next. */
  signIn(email: string, password: string): Promise<"signed_in" | "needs_code">;
  verifyCode(code: string): Promise<void>;
  cancelCode(): void;
  signOut(): Promise<void>;
  /** "Back up now": a full cycle, whatever the timers say. */
  syncNow(): Promise<void>;
  /** Re-read the outbox counts (after a retry from the Backup screen). */
  refreshCounts(): Promise<void>;
}

const SyncContext = createContext<SyncContextValue | null>(null);

/** How often to look at the outbox. A local query; no network unless there is work. */
const TICK_MS = 30_000;
/** Pull the other device's changes at least this often while the app is open. */
const PULL_EVERY_MS = 5 * 60_000;

// React Native's fetch is the WHATWG one; FetchLike is the narrow slice the sync
// client uses, so this cast only forgets methods it never calls.
const appFetch = globalThis.fetch as unknown as FetchLike;

/**
 * Runs the sync engine in the background (ADR-017). Sync never blocks anything:
 * every screen keeps working from SQLite whether this is signed in, offline or
 * failing (rule 9). When it runs:
 *   - on start and on sign-in;
 *   - when the app comes back to the foreground;
 *   - every 30 s if something is waiting in the outbox (so a sale backs up soon
 *     after it is made, without every screen having to ask);
 *   - every 5 minutes otherwise, to bring in the other device's changes;
 *   - on "Back up now".
 */
export function SyncProvider({ children }: { children: ReactNode }) {
  const { repo, device } = useApp();
  const config = useMemo(() => supabaseConfig(), []);

  const [phase, setPhase] = useState<BackupPhase>(config ? "signed_out" : "not_configured");
  const [email, setEmail] = useState<string | null>(null);
  const [counts, setCounts] = useState({ pending: 0, failed: 0 });
  const [lastBackupAt, setLastBackup] = useState<string | null>(null);
  const [lastError, setLastError] = useState<string | null>(null);
  const [dataVersion, setDataVersion] = useState(0);

  const running = useRef(false);
  const lastCycleAt = useRef(0);

  const session = useMemo(
    () =>
      config
        ? new SessionManager(config, appFetch, (reason) => {
            setEmail(null);
            setPhase("signed_out");
            setLastError(reason);
          })
        : null,
    [config],
  );

  const refreshCounts = useCallback(async () => {
    setCounts(await outboxSummary(repo));
    setLastBackup(await readLastBackupAt(repo));
  }, [repo]);

  const runCycle = useCallback(async () => {
    if (!config || !session?.current || running.current) return;
    running.current = true;
    lastCycleAt.current = Date.now();
    setPhase("syncing");
    try {
      let pulledSomething = false;
      const store = sqliteLocalStore(repo, { id: device.id, receiptPrefix: device.receipt_prefix });
      const local = {
        ...store,
        applyPulledRows: async (table: string, rows: readonly Record<string, unknown>[]) => {
          await store.applyPulledRows(table, rows);
          if (rows.length > 0) pulledSomething = true;
        },
      };
      const status = await runSyncCycle(supabaseRemote(config, appFetch, session), local);
      if (status.lastSyncedAt) await setLastBackupAt(repo, status.lastSyncedAt);
      setLastError(status.lastError);
      // Pictures ride along after the rows (ADR-021); a failure waits for next time.
      const token = session.current ? await session.accessToken().catch(() => null) : null;
      if (token) {
        const pictures = await transferImages(repo, config, appFetch, token).catch(() => null);
        if (pictures && pictures.downloaded > 0) pulledSomething = true;
      }
      if (pulledSomething) setDataVersion((v) => v + 1);
      setPhase(session.current ? status.phase : "signed_out");
    } catch (error) {
      setLastError(error instanceof Error ? error.message : String(error));
      setPhase(session.current ? "idle" : "signed_out");
    } finally {
      running.current = false;
      await refreshCounts();
    }
  }, [config, session, repo, device, refreshCounts]);

  // Restore a saved sign-in, then do a first sync.
  useEffect(() => {
    let cancelled = false;
    (async () => {
      await refreshCounts();
      if (!session) return;
      const saved = await session.restore();
      if (cancelled || !saved) return;
      setEmail(saved.email);
      setPhase("idle");
      await runCycle();
    })();
    return () => {
      cancelled = true;
    };
  }, [session, refreshCounts, runCycle]);

  // The timers and the foreground trigger.
  useEffect(() => {
    if (!session) return;
    const tick = async () => {
      if (!session.current || running.current) return;
      const { pending } = await outboxSummary(repo);
      setCounts((c) => (c.pending === pending ? c : { ...c, pending }));
      const since = Date.now() - lastCycleAt.current;
      if ((pending > 0 && since >= TICK_MS) || since >= PULL_EVERY_MS) await runCycle();
    };
    const timer = setInterval(tick, TICK_MS);
    const subscription = AppState.addEventListener("change", (state) => {
      if (state === "active" && Date.now() - lastCycleAt.current > 60_000) void runCycle();
    });
    return () => {
      clearInterval(timer);
      subscription.remove();
    };
  }, [session, repo, runCycle]);

  const finishSignIn = useCallback(
    async (signedIn: { readonly userId: string; readonly email: string }) => {
      await bindAccount(repo, signedIn.userId);
      setEmail(signedIn.email);
      setLastError(null);
      setPhase("idle");
      await runCycle();
    },
    [repo, runCycle],
  );

  const signIn = useCallback(
    async (address: string, password: string) => {
      if (!session) throw new Error("Backup is not set up in this version of the app.");
      const result = await session.signIn(address, password);
      if (result.kind === "needs_code") return "needs_code";
      await finishSignIn(result.session);
      return "signed_in";
    },
    [session, finishSignIn],
  );

  const verifyCode = useCallback(
    async (code: string) => {
      if (!session) throw new Error("Backup is not set up in this version of the app.");
      await finishSignIn(await session.verifyCode(code));
    },
    [session, finishSignIn],
  );

  const cancelCode = useCallback(() => session?.cancelCode(), [session]);

  const signOut = useCallback(async () => {
    if (!session) return;
    await session.signOut();
    setEmail(null);
    setPhase("signed_out");
  }, [session]);

  const value = useMemo<SyncContextValue>(
    () => ({
      phase,
      email,
      pending: counts.pending,
      failed: counts.failed,
      lastBackupAt,
      lastError,
      dataVersion,
      signIn,
      verifyCode,
      cancelCode,
      signOut,
      syncNow: runCycle,
      refreshCounts,
    }),
    [
      phase,
      email,
      counts,
      lastBackupAt,
      lastError,
      dataVersion,
      signIn,
      verifyCode,
      cancelCode,
      signOut,
      runCycle,
      refreshCounts,
    ],
  );

  return <SyncContext.Provider value={value}>{children}</SyncContext.Provider>;
}

export function useSync(): SyncContextValue {
  const value = useContext(SyncContext);
  if (!value) throw new Error("useSync must be used inside SyncProvider");
  return value;
}
