import { type ReactNode, createContext, useContext, useEffect, useState } from "react";
import type { Session } from "@supabase/supabase-js";
import { signInErrorMessage } from "@sammys/core";
import { supabase } from "./supabase";

interface DeviceAuthState {
  readonly session: Session | null;
  readonly loading: boolean;
  signIn: (email: string, password: string) => Promise<{ error: string | null }>;
  signOut: () => Promise<void>;
}

const DeviceAuthContext = createContext<DeviceAuthState | null>(null);

/**
 * The device's own long-lived Supabase session (ADR-010, role='device') — signed in
 * once during setup, persisted via AsyncStorage, refreshed automatically. This is
 * deliberately *not* per-staff: which cashier is currently active is separate local
 * state (see staffSession.tsx), not a Supabase Auth session.
 */
export function DeviceAuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => {
      setSession(data.session);
      setLoading(false);
    });

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((_event, nextSession) => {
      setSession(nextSession);
    });

    return () => subscription.unsubscribe();
  }, []);

  return (
    <DeviceAuthContext.Provider
      value={{
        session,
        loading,
        signIn: async (email, password) => {
          const { error } = await supabase.auth.signInWithPassword({ email, password });
          // Same neutral wording as the portal: device setup is done in front of
          // whoever is in the shop, and the raw error distinguishes a real
          // device account from a typo.
          return { error: signInErrorMessage(error) };
        },
        signOut: async () => {
          await supabase.auth.signOut();
        },
      }}
    >
      {children}
    </DeviceAuthContext.Provider>
  );
}

export function useDeviceAuth(): DeviceAuthState {
  const ctx = useContext(DeviceAuthContext);
  if (!ctx) throw new Error("useDeviceAuth must be used within DeviceAuthProvider");
  return ctx;
}
