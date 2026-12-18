import {
  type ReactNode,
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
} from "react";
import { AppState } from "react-native";
import { hasPin } from "./pinStore";

/**
 * Locks on every cold start, and again when the app returns from the background
 * after AUTO_LOCK_MS. Short enough that a phone left on a client's table is locked;
 * long enough that switching to WhatsApp to send a receipt does not lock her out.
 */
export const AUTO_LOCK_MS = 60_000;

export type LockStatus = "loading" | "setup" | "locked" | "unlocked";

interface LockState {
  readonly status: LockStatus;
  unlock(): void;
  lock(): void;
  pinCreated(): void;
}

const LockContext = createContext<LockState | null>(null);

export function LockProvider({ children }: { children: ReactNode }) {
  const [status, setStatus] = useState<LockStatus>("loading");
  const backgroundedAt = useRef<number | null>(null);

  useEffect(() => {
    let cancelled = false;
    hasPin().then(
      (exists) => {
        if (!cancelled) setStatus(exists ? "locked" : "setup");
      },
      // Secure storage unreadable: fail closed. The unlock screen says it
      // couldn't check the PIN, rather than a blank screen forever.
      () => {
        if (!cancelled) setStatus("locked");
      },
    );
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    const subscription = AppState.addEventListener("change", (next) => {
      if (next === "background") {
        backgroundedAt.current = Date.now();
      } else if (next === "active" && backgroundedAt.current !== null) {
        const away = Date.now() - backgroundedAt.current;
        backgroundedAt.current = null;
        if (away >= AUTO_LOCK_MS)
          setStatus((current) => (current === "unlocked" ? "locked" : current));
      }
    });
    return () => subscription.remove();
  }, []);

  const unlock = useCallback(() => setStatus("unlocked"), []);
  const lock = useCallback(
    () => setStatus((current) => (current === "unlocked" ? "locked" : current)),
    [],
  );
  const pinCreated = useCallback(() => setStatus("unlocked"), []);

  return (
    <LockContext.Provider value={{ status, unlock, lock, pinCreated }}>
      {children}
    </LockContext.Provider>
  );
}

export function useLock(): LockState {
  const value = useContext(LockContext);
  if (!value) throw new Error("useLock must be used inside LockProvider");
  return value;
}
