import { type ReactNode, createContext, useCallback, useContext, useEffect, useRef, useState } from "react";
import { type StaffRole, hashPin, needsRehash, pinLockoutMs, verifyPin } from "@sammys/core";
import { getDb } from "./db";
import { writeLocal } from "./sync/writeLocal";

export interface ActiveStaff {
  readonly id: string;
  readonly fullName: string;
  readonly role: StaffRole;
}

export interface StaffRow {
  id: string;
  full_name: string;
  role: StaffRole;
  pin_hash: string | null;
}

interface StaffSessionState {
  readonly active: ActiveStaff | null;
  readonly staffList: readonly StaffRow[];
  readonly loadingStaffList: boolean;
  loadStaffList: () => Promise<void>;
  unlock: (staffId: string, pin: string) => Promise<{ ok: boolean; error?: string }>;
  /** ms remaining before this staff member may try their PIN again; 0 when not locked. */
  lockoutRemainingMs: (staffId: string) => number;
  lock: () => void;
  /**
   * Verifies a PIN against any staff member WITHOUT switching who's logged in —
   * this is manager-approval's building block (BRIEF §5.3: a manager PIN
   * authorizes an action, it doesn't hand the till over to them).
   */
  verifyStaffPin: (staffId: string, pin: string) => Promise<{ ok: boolean; staff?: ActiveStaff; error?: string }>;
  /** Call on any user interaction — resets the auto-lock idle timer. */
  recordActivity: () => void;
}

const StaffSessionContext = createContext<StaffSessionState | null>(null);

/**
 * Default auto-lock idle timeout. BRIEF §5.3 requires this be "configurable" but
 * doesn't name a value — this is a UX/security default, not an invented business
 * rule (CLAUDE.md rule 2 is about money/fee policy, not idle-timer minutes), so a
 * sensible default is fine here. Overridable later via `settings['pos.auto_lock_minutes']`
 * once the admin Settings screen exists (Phase 2+) — no schema change needed.
 */
const DEFAULT_AUTO_LOCK_MINUTES = 5;

export function StaffSessionProvider({ children }: { children: ReactNode }) {
  const [active, setActive] = useState<ActiveStaff | null>(null);
  const [staffList, setStaffList] = useState<readonly StaffRow[]>([]);
  const [loadingStaffList, setLoadingStaffList] = useState(false);
  const idleTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  // Consecutive PIN failures per staff member, and when their lockout expires.
  // Deliberately in-memory only: this is a speed bump against someone guessing
  // at the counter, and it resets on app restart rather than being a durable
  // penalty that could strand a cashier mid-shift (see pinLockoutMs).
  const pinFailures = useRef<Map<string, { count: number; until: number }>>(new Map());

  const lockoutRemainingMs = useCallback((staffId: string): number => {
    const entry = pinFailures.current.get(staffId);
    if (!entry) return 0;
    return Math.max(0, entry.until - Date.now());
  }, []);

  const lock = useCallback(() => {
    setActive(null);
    if (idleTimer.current) clearTimeout(idleTimer.current);
  }, []);

  const recordActivity = useCallback(() => {
    if (idleTimer.current) clearTimeout(idleTimer.current);
    if (!active) return;
    idleTimer.current = setTimeout(lock, DEFAULT_AUTO_LOCK_MINUTES * 60 * 1000);
  }, [active, lock]);

  useEffect(() => {
    recordActivity();
    return () => {
      if (idleTimer.current) clearTimeout(idleTimer.current);
    };
  }, [recordActivity]);

  const loadStaffList = useCallback(async () => {
    setLoadingStaffList(true);
    // Reads the local mirror, not Supabase directly — this is what makes PIN unlock
    // actually work offline (BRIEF §5.3), not just PIN verification in isolation.
    // On a device's very first run, before the first sync cycle completes, this is
    // legitimately empty; the list fills in as soon as the initial pull of the
    // "full"-scope staff table lands (SyncProvider kicks that off immediately).
    try {
      const db = await getDb();
      const rows = await db.getAllAsync<StaffRow>(
        `select id, full_name, role, pin_hash from staff where is_active = 1`,
      );
      setStaffList(rows);
    } finally {
      setLoadingStaffList(false);
    }
  }, []);

  /**
   * Re-saves a PIN at the current work factor after a successful unlock
   * (ADR-013). bcrypt embeds its cost in the hash, so a PIN hashed at the old
   * cost stays slow forever until replaced — this migrates each staff member
   * transparently the first time they unlock, with nobody re-entering anything.
   *
   * Deliberately fire-and-forget and fully swallowed: the person is already
   * verified and the till must open. A failure here just means they get the
   * slow path again next time, which is not worth blocking a queue over.
   */
  const rehashInBackground = useCallback((staffId: string, pin: string) => {
    void (async () => {
      try {
        const pin_hash = hashPin(pin);
        await writeLocal("staff", "update", { id: staffId, pin_hash });
        setStaffList((prev) => prev.map((row) => (row.id === staffId ? { ...row, pin_hash } : row)));
      } catch {
        // Intentionally ignored — see above.
      }
    })();
  }, []);

  const unlock = useCallback(
    async (staffId: string, pin: string): Promise<{ ok: boolean; error?: string }> => {
      const staff = staffList.find((row) => row.id === staffId);
      if (!staff) return { ok: false, error: "Staff member not found" };
      if (!staff.pin_hash) {
        return { ok: false, error: "No PIN set for this staff member — ask a manager to set one" };
      }

      const waitMs = lockoutRemainingMs(staffId);
      if (waitMs > 0) {
        const seconds = Math.ceil(waitMs / 1000);
        return { ok: false, error: `Too many wrong PINs. Try again in ${seconds}s.` };
      }

      if (!(await verifyPin(pin, staff.pin_hash))) {
        const entry = pinFailures.current.get(staffId);
        const count = (entry?.count ?? 0) + 1;
        const lockMs = pinLockoutMs(count);
        pinFailures.current.set(staffId, { count, until: lockMs > 0 ? Date.now() + lockMs : 0 });
        return {
          ok: false,
          error:
            lockMs > 0
              ? `Too many wrong PINs. Try again in ${Math.ceil(lockMs / 1000)}s.`
              : "Incorrect PIN",
        };
      }

      pinFailures.current.delete(staffId);
      if (needsRehash(staff.pin_hash)) rehashInBackground(staff.id, pin);
      setActive({ id: staff.id, fullName: staff.full_name, role: staff.role });
      return { ok: true };
    },
    [staffList, lockoutRemainingMs, rehashInBackground],
  );

  const verifyStaffPin = useCallback(
    async (staffId: string, pin: string): Promise<{ ok: boolean; staff?: ActiveStaff; error?: string }> => {
      const staff = staffList.find((row) => row.id === staffId);
      if (!staff) return { ok: false, error: "Staff member not found" };
      if (!staff.pin_hash) return { ok: false, error: "No PIN set for this staff member" };
      if (!(await verifyPin(pin, staff.pin_hash))) return { ok: false, error: "Incorrect PIN" };
      return { ok: true, staff: { id: staff.id, fullName: staff.full_name, role: staff.role } };
    },
    [staffList],
  );

  return (
    <StaffSessionContext.Provider
      value={{
        active,
        staffList,
        loadingStaffList,
        loadStaffList,
        unlock,
        lockoutRemainingMs,
        verifyStaffPin,
        lock,
        recordActivity,
      }}
    >
      {children}
    </StaffSessionContext.Provider>
  );
}

export function useStaffSession(): StaffSessionState {
  const ctx = useContext(StaffSessionContext);
  if (!ctx) throw new Error("useStaffSession must be used within StaffSessionProvider");
  return ctx;
}
