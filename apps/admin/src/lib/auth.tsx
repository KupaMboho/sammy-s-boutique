import type { Session } from "@supabase/supabase-js";
import { useQuery } from "@tanstack/react-query";
import { type ReactNode, createContext, useContext, useEffect, useState } from "react";
import { type Membership, readMembership } from "./membership";
import { readAssurance } from "./mfa";
import { supabase } from "./supabase";

interface AuthState {
  readonly session: Session | null;
  /** True until the stored session has been read. */
  readonly loading: boolean;
  readonly membership: Membership | null;
  /** Signed in, but the login has no active staff row. */
  readonly noAccess: boolean;
  readonly membershipError: Error | null;
  /** Arrived from an invite or reset email: choose a password first. */
  readonly mustSetPassword: boolean;
  readonly passwordSet: () => void;
  /** Two-step sign-in is on and this session has not given its code yet. */
  readonly needsCode: boolean;
  /** The verified authenticator, when two-step sign-in is on. */
  readonly factorId: string | null;
  readonly assuranceError: Error | null;
}

const AuthContext = createContext<AuthState | null>(null);

function arrivedToSetPassword(): boolean {
  const hash = window.location.hash;
  return hash.includes("type=invite") || hash.includes("type=recovery");
}

export function AuthProvider({ children }: { readonly children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [loading, setLoading] = useState(true);
  const [mustSetPassword, setMustSetPassword] = useState(arrivedToSetPassword);

  useEffect(() => {
    void supabase.auth.getSession().then(({ data }) => {
      setSession(data.session);
      setLoading(false);
    });
    const { data } = supabase.auth.onAuthStateChange((event, next) => {
      setSession(next);
      if (event === "PASSWORD_RECOVERY") setMustSetPassword(true);
    });
    return () => data.subscription.unsubscribe();
  }, []);

  const userId = session?.user.id ?? null;
  const member = useQuery({
    queryKey: ["membership", userId],
    enabled: userId !== null,
    queryFn: async () => {
      const { data, error } = await supabase.rpc("my_membership");
      return readMembership(userId ?? "", data, error);
    },
  });

  // Keyed by the access token: giving a code issues a new one, so this re-reads.
  const assurance = useQuery({
    queryKey: ["assurance", session?.access_token ?? null],
    enabled: userId !== null,
    queryFn: readAssurance,
  });

  const result = member.data;
  const value: AuthState = {
    session,
    loading: loading || (userId !== null && (member.isPending || assurance.isPending)),
    membership: result?.kind === "member" ? result.membership : null,
    noAccess: result?.kind === "no_access",
    membershipError: member.error,
    mustSetPassword,
    passwordSet: () => setMustSetPassword(false),
    needsCode: assurance.data?.needsCode ?? false,
    factorId: assurance.data?.factorId ?? null,
    assuranceError: assurance.error,
  };
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthState {
  const state = useContext(AuthContext);
  if (!state) throw new Error("useAuth outside AuthProvider");
  return state;
}

export async function signOut(): Promise<void> {
  await supabase.auth.signOut();
}
