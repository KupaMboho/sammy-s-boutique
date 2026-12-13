import { type ReactNode, createContext, useContext, useEffect, useState } from "react";
import type { Session } from "@supabase/supabase-js";
import type { StaffRole } from "@sammys/core";
import { forgetActiveStoreIfNotMine } from "./activeStore";
import { supabase } from "./supabase";

interface AuthState {
  readonly session: Session | null;
  readonly loading: boolean;
  /**
   * True while the current session came from a password-recovery or invite link
   * (Supabase's PASSWORD_RECOVERY auth event) rather than a normal sign-in. Such a
   * session is real but temporary — the account has no usable password yet, so the
   * app must force a "set your password" screen rather than the normal shell,
   * otherwise the person is silently logged into an empty dashboard with no way to
   * log back in once this session ends.
   */
  readonly needsPasswordSetup: boolean;
  /** From app_metadata — only owner/manager ever get a personal admin session (ADR-010). */
  readonly role: StaffRole | null;
  readonly storeId: string | null;
  signOut: () => Promise<void>;
  completePasswordSetup: () => void;
}

const AuthContext = createContext<AuthState | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [loading, setLoading] = useState(true);
  const [needsPasswordSetup, setNeedsPasswordSetup] = useState(false);

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => {
      // A branch selection left by whoever used this browser last is not this
      // person's choice — see forgetActiveStoreIfNotMine.
      forgetActiveStoreIfNotMine(data.session?.user.id ?? null);
      setSession(data.session);
      setLoading(false);
    });

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((event, nextSession) => {
      forgetActiveStoreIfNotMine(nextSession?.user.id ?? null);
      setSession(nextSession);
      if (event === "PASSWORD_RECOVERY") setNeedsPasswordSetup(true);
    });

    return () => subscription.unsubscribe();
  }, []);

  const role = (session?.user.app_metadata?.role as StaffRole | undefined) ?? null;
  const storeId = (session?.user.app_metadata?.store_id as string | undefined) ?? null;

  return (
    <AuthContext.Provider
      value={{
        session,
        loading,
        needsPasswordSetup,
        role,
        storeId,
        signOut: async () => {
          await supabase.auth.signOut();
        },
        completePasswordSetup: () => setNeedsPasswordSetup(false),
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthState {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used within AuthProvider");
  return ctx;
}
