/**
 * The device's whole conversation with Supabase, over plain HTTPS (ADR-017):
 * password sign-in and token refresh (Auth), and three database functions
 * (`sync_push`, `sync_pull`, `sync_changed_tables`). No client library: these
 * five calls are all the app needs, and `fetch` is injected so every one of them
 * is tested without a network.
 */

import type { PushOutcome, RemoteClient } from "./engine";
import { fromRemoteRow, toRemotePayload } from "./rows";
import type { PullResult, QueuedMutation, SyncTable } from "./types";
import { type WatermarkStore, decodeCursor, encodeCursor } from "./watermark";

export interface SupabaseConfig {
  /** https://<project>.supabase.co */
  readonly url: string;
  /** The project's publishable (anon) key. Safe in the app: RLS guards the data. */
  readonly key: string;
}

export type FetchLike = (
  input: string,
  init?: {
    method?: string;
    headers?: Record<string, string>;
    body?: string;
    signal?: AbortSignal;
  },
) => Promise<{
  ok: boolean;
  status: number;
  json(): Promise<unknown>;
  text(): Promise<string>;
}>;

export interface Session {
  readonly accessToken: string;
  readonly refreshToken: string;
  /** Unix seconds. */
  readonly expiresAt: number;
  readonly userId: string;
  readonly email: string;
}

/** The server said no (wrong password, revoked session). Not a network problem. */
export class AuthError extends Error {
  override readonly name = "AuthError";
}

const DEFAULT_TIMEOUT_MS = 30_000;

function base(config: SupabaseConfig): string {
  return config.url.replace(/\/+$/, "");
}

async function request(
  fetchFn: FetchLike,
  url: string,
  init: { method: string; headers: Record<string, string>; body?: string },
  timeoutMs: number,
) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetchFn(url, { ...init, signal: controller.signal });
  } catch (error) {
    if (controller.signal.aborted) throw new Error("The server took too long to answer");
    throw error;
  } finally {
    clearTimeout(timer);
  }
}

async function errorText(response: { json(): Promise<unknown>; status: number }): Promise<string> {
  try {
    const body = (await response.json()) as Record<string, unknown>;
    const text =
      body.error_description ?? body.msg ?? body.message ?? body.error ?? body.hint ?? null;
    if (typeof text === "string" && text) return text;
  } catch {
    // Not JSON; fall through to the status code.
  }
  return `Server answered ${response.status}`;
}

function toSession(body: Record<string, unknown>, nowSeconds: number): Session {
  const user = (body.user ?? {}) as Record<string, unknown>;
  const accessToken = body.access_token;
  const refreshToken = body.refresh_token;
  if (typeof accessToken !== "string" || typeof refreshToken !== "string") {
    throw new AuthError("The server's sign-in answer was incomplete");
  }
  const expiresAt =
    typeof body.expires_at === "number"
      ? body.expires_at
      : nowSeconds + (typeof body.expires_in === "number" ? body.expires_in : 3600);
  return {
    accessToken,
    refreshToken,
    expiresAt,
    userId: typeof user.id === "string" ? user.id : "",
    email: typeof user.email === "string" ? user.email : "",
  };
}

async function tokenRequest(
  config: SupabaseConfig,
  fetchFn: FetchLike,
  grant: "password" | "refresh_token",
  body: Record<string, string>,
  nowSeconds: number,
): Promise<Session> {
  const response = await request(
    fetchFn,
    `${base(config)}/auth/v1/token?grant_type=${grant}`,
    {
      method: "POST",
      headers: { apikey: config.key, "Content-Type": "application/json" },
      body: JSON.stringify(body),
    },
    DEFAULT_TIMEOUT_MS,
  );
  if (!response.ok) {
    const message = await errorText(response);
    if (response.status >= 400 && response.status < 500) {
      throw new AuthError(
        grant === "password" && /invalid/i.test(message)
          ? "That email and password don't match."
          : message,
      );
    }
    throw new Error(message);
  }
  return toSession((await response.json()) as Record<string, unknown>, nowSeconds);
}

export function signInWithPassword(
  config: SupabaseConfig,
  fetchFn: FetchLike,
  email: string,
  password: string,
  nowSeconds = Math.floor(Date.now() / 1000),
): Promise<Session> {
  return tokenRequest(config, fetchFn, "password", { email: email.trim(), password }, nowSeconds);
}

export function refreshSession(
  config: SupabaseConfig,
  fetchFn: FetchLike,
  refreshToken: string,
  nowSeconds = Math.floor(Date.now() / 1000),
): Promise<Session> {
  return tokenRequest(
    config,
    fetchFn,
    "refresh_token",
    { refresh_token: refreshToken },
    nowSeconds,
  );
}

/** Refresh a minute early, so a token never expires mid-cycle. */
export function needsRefresh(session: Session, nowSeconds: number): boolean {
  return session.expiresAt - nowSeconds < 60;
}

/** Ends the session on the server too. Best effort: signing out works offline. */
export async function signOutRemote(
  config: SupabaseConfig,
  fetchFn: FetchLike,
  accessToken: string,
): Promise<void> {
  try {
    await request(
      fetchFn,
      `${base(config)}/auth/v1/logout`,
      {
        method: "POST",
        headers: { apikey: config.key, Authorization: `Bearer ${accessToken}` },
      },
      10_000,
    );
  } catch {
    // Offline: the local session is cleared anyway; the token expires on its own.
  }
}

/** Hands out a valid access token, refreshing it when needed; null when signed out. */
export interface TokenSource {
  accessToken(): Promise<string | null>;
}

export interface RemoteOptions {
  readonly pageSize?: number;
  readonly timeoutMs?: number;
}

interface PushResultRow {
  readonly id: string;
  readonly ok: boolean;
  readonly error?: string;
}

export function supabaseRemote(
  config: SupabaseConfig,
  fetchFn: FetchLike,
  tokens: TokenSource,
  options: RemoteOptions = {},
): RemoteClient {
  const pageSize = options.pageSize ?? 500;
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;

  async function rpc<T>(name: string, args: Record<string, unknown>): Promise<T> {
    const token = await tokens.accessToken();
    if (!token) throw new AuthError("Not signed in");
    const response = await request(
      fetchFn,
      `${base(config)}/rest/v1/rpc/${name}`,
      {
        method: "POST",
        headers: {
          apikey: config.key,
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify(args),
      },
      timeoutMs,
    );
    if (!response.ok) throw new Error(await errorText(response));
    return (await response.json()) as T;
  }

  return {
    async isOnline() {
      try {
        if (!(await tokens.accessToken())) return false;
        const response = await request(
          fetchFn,
          `${base(config)}/auth/v1/health`,
          { method: "GET", headers: { apikey: config.key } },
          10_000,
        );
        return response.ok;
      } catch {
        return false;
      }
    },

    async push(mutations: readonly QueuedMutation[]): Promise<readonly PushOutcome[]> {
      const results = await rpc<PushResultRow[]>("sync_push", {
        mutations: mutations.map((m) => ({
          id: m.id,
          table: m.table,
          op: m.op,
          payload: toRemotePayload(m.table, m.payload),
        })),
      });
      const byId = new Map(results.map((r) => [r.id, r]));
      return mutations.map((m): PushOutcome => {
        const result = byId.get(m.id);
        if (!result) return { ok: false, error: "The server did not answer for this change" };
        return result.ok ? { ok: true } : { ok: false, error: result.error ?? "Refused" };
      });
    },

    async pull(table: string, watermark: string | null): Promise<PullResult> {
      const cursor = decodeCursor(watermark);
      const rows = await rpc<Record<string, unknown>[]>("sync_pull", {
        tbl: table,
        after_ts: cursor?.stamp ?? null,
        after_id: cursor?.id ?? null,
        max_rows: pageSize,
      });
      const last = rows[rows.length - 1];
      const nextWatermark =
        last && typeof last.server_updated_at === "string" && typeof last.id === "string"
          ? encodeCursor({ stamp: last.server_updated_at, id: last.id })
          : watermark;
      return {
        table,
        rows: rows.map((row) => fromRemoteRow(table as SyncTable, row)),
        nextWatermark: rows.length === 0 ? null : nextWatermark,
        hasMore: rows.length >= pageSize,
      };
    },

    async changedTables(watermarks: WatermarkStore, tables: readonly string[]) {
      const after: Record<string, { ts: string; id: string } | null> = {};
      for (const table of tables) {
        const cursor = decodeCursor(watermarks[table] ?? null);
        after[table] = cursor ? { ts: cursor.stamp, id: cursor.id } : null;
      }
      return rpc<string[]>("sync_changed_tables", { watermarks: after });
    },
  };
}
