import {
  AuthError,
  type FetchLike,
  type Session,
  type SupabaseConfig,
  type TokenSource,
  needsRefresh,
  refreshSession,
  signInWithPassword,
  signOutRemote,
} from "@sammys/sync";
import * as SecureStore from "expo-secure-store";

/**
 * The Supabase session, kept in SecureStore (PLAN.md §4: sign in once per device;
 * the PIN guards the app after that). Split across two keys so each value stays
 * well under SecureStore's size limit. The password is never stored.
 */
const KEY_ACCOUNT = "sb.sync_account"; // { userId, email, refreshToken }
const KEY_ACCESS = "sb.sync_access"; // { accessToken, expiresAt }

const nowSeconds = () => Math.floor(Date.now() / 1000);

async function save(session: Session): Promise<void> {
  await SecureStore.setItemAsync(
    KEY_ACCOUNT,
    JSON.stringify({
      userId: session.userId,
      email: session.email,
      refreshToken: session.refreshToken,
    }),
  );
  await SecureStore.setItemAsync(
    KEY_ACCESS,
    JSON.stringify({ accessToken: session.accessToken, expiresAt: session.expiresAt }),
  );
}

async function clear(): Promise<void> {
  await SecureStore.deleteItemAsync(KEY_ACCOUNT);
  await SecureStore.deleteItemAsync(KEY_ACCESS);
}

async function load(): Promise<Session | null> {
  try {
    const account = await SecureStore.getItemAsync(KEY_ACCOUNT);
    if (!account) return null;
    const { userId, email, refreshToken } = JSON.parse(account) as Record<string, string>;
    const access = await SecureStore.getItemAsync(KEY_ACCESS);
    const { accessToken = "", expiresAt = 0 } = access
      ? (JSON.parse(access) as { accessToken?: string; expiresAt?: number })
      : {};
    if (!userId || !refreshToken) return null;
    return { userId, email: email ?? "", refreshToken, accessToken, expiresAt };
  } catch {
    return null;
  }
}

export class SessionManager implements TokenSource {
  private session: Session | null = null;
  private refreshing: Promise<Session | null> | null = null;

  constructor(
    private readonly config: SupabaseConfig,
    private readonly fetchFn: FetchLike,
    /** The server refused the saved session (revoked, password changed). */
    private readonly onSignedOut: () => void,
  ) {}

  async restore(): Promise<Session | null> {
    this.session = await load();
    return this.session;
  }

  get current(): Session | null {
    return this.session;
  }

  async signIn(email: string, password: string): Promise<Session> {
    const session = await signInWithPassword(this.config, this.fetchFn, email, password);
    await save(session);
    this.session = session;
    return session;
  }

  async signOut(): Promise<void> {
    const session = this.session;
    this.session = null;
    await clear();
    if (session?.accessToken) await signOutRemote(this.config, this.fetchFn, session.accessToken);
  }

  async accessToken(): Promise<string | null> {
    const session = this.session;
    if (!session) return null;
    if (!needsRefresh(session, nowSeconds())) return session.accessToken;
    // One refresh at a time: refresh tokens are single-use on Supabase.
    this.refreshing ??= this.refresh(session).finally(() => {
      this.refreshing = null;
    });
    return (await this.refreshing)?.accessToken ?? null;
  }

  private async refresh(session: Session): Promise<Session | null> {
    try {
      const next = await refreshSession(this.config, this.fetchFn, session.refreshToken);
      const merged = { ...next, email: next.email || session.email };
      await save(merged);
      this.session = merged;
      return merged;
    } catch (error) {
      if (error instanceof AuthError) {
        this.session = null;
        await clear();
        this.onSignedOut();
        return null;
      }
      throw error; // offline: try again next time, still signed in
    }
  }
}
