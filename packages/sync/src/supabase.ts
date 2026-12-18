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

/** The first verified authenticator-app factor on the user, if they turned codes on (ADR-020). */
function verifiedTotpFactor(body: Record<string, unknown>): string | null {
  const user = (body.user ?? {}) as Record<string, unknown>;
  const factors = Array.isArray(user.factors) ? (user.factors as Record<string, unknown>[]) : [];
  const factor = factors.find((f) => f.factor_type === "totp" && f.status === "verified");
  return factor && typeof factor.id === "string" ? factor.id : null;
}

async function tokenRequest(
  config: SupabaseConfig,
  fetchFn: FetchLike,
  grant: "password" | "refresh_token",
  body: Record<string, string>,
  nowSeconds: number,
): Promise<Session> {
  return (await tokenAnswer(config, fetchFn, grant, body, nowSeconds)).session;
}

async function tokenAnswer(
  config: SupabaseConfig,
  fetchFn: FetchLike,
  grant: "password" | "refresh_token",
  body: Record<string, string>,
  nowSeconds: number,
): Promise<{ session: Session; totpFactorId: string | null }> {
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
  const answer = (await response.json()) as Record<string, unknown>;
  return { session: toSession(answer, nowSeconds), totpFactorId: verifiedTotpFactor(answer) };
}

/**
 * A password sign-in. When the person has authenticator codes on, the session is
 * only a first step (aal1): the server refuses their data until `verifyTotpCode`
 * turns it into a full one, so it must not be saved or used for sync yet.
 */
export type PasswordSignIn =
  | { readonly kind: "signed_in"; readonly session: Session }
  | { readonly kind: "needs_code"; readonly partial: Session; readonly factorId: string };

export async function signInStep(
  config: SupabaseConfig,
  fetchFn: FetchLike,
  email: string,
  password: string,
  nowSeconds = Math.floor(Date.now() / 1000),
): Promise<PasswordSignIn> {
  const { session, totpFactorId } = await tokenAnswer(
    config,
    fetchFn,
    "password",
    { email: email.trim(), password },
    nowSeconds,
  );
  return totpFactorId
    ? { kind: "needs_code", partial: session, factorId: totpFactorId }
    : { kind: "signed_in", session };
}

/** Second step: the 6-digit code from the authenticator app. Returns the full session. */
export async function verifyTotpCode(
  config: SupabaseConfig,
  fetchFn: FetchLike,
  partial: Session,
  factorId: string,
  code: string,
  nowSeconds = Math.floor(Date.now() / 1000),
): Promise<Session> {
  const digits = code.replace(/\s/g, "");
  if (!/^\d{6}$/.test(digits)) throw new AuthError("Enter the 6-digit code from your app.");
  const headers = {
    apikey: config.key,
    Authorization: `Bearer ${partial.accessToken}`,
    "Content-Type": "application/json",
  };
  const factorUrl = `${base(config)}/auth/v1/factors/${encodeURIComponent(factorId)}`;
  const challenge = await request(
    fetchFn,
    `${factorUrl}/challenge`,
    { method: "POST", headers, body: "{}" },
    DEFAULT_TIMEOUT_MS,
  );
  if (!challenge.ok) throw await codeError(challenge);
  const { id: challengeId } = (await challenge.json()) as { id?: unknown };
  if (typeof challengeId !== "string") throw new Error("The server's code check was incomplete");
  const verify = await request(
    fetchFn,
    `${factorUrl}/verify`,
    { method: "POST", headers, body: JSON.stringify({ challenge_id: challengeId, code: digits }) },
    DEFAULT_TIMEOUT_MS,
  );
  if (!verify.ok) throw await codeError(verify);
  const session = toSession((await verify.json()) as Record<string, unknown>, nowSeconds);
  return {
    ...session,
    email: session.email || partial.email,
    userId: session.userId || partial.userId,
  };
}

async function codeError(response: { json(): Promise<unknown>; status: number }): Promise<Error> {
  const message = await errorText(response);
  if (response.status >= 400 && response.status < 500) {
    return new AuthError(
      /invalid|expired|mismatch/i.test(message)
        ? "That code didn't work. Check the time on your phone and try a fresh code."
        : message,
    );
  }
  return new Error(message);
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

/**
 * The assurance level inside an access token ("aal1" password only, "aal2" with a
 * code). Decoded by hand: Hermes has no Buffer, and atob is not on every engine.
 */
export function tokenAal(accessToken: string): string | null {
  const part = accessToken.split(".")[1];
  if (!part) return null;
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";
  let bits = 0;
  let value = 0;
  let text = "";
  for (const char of part.replace(/=+$/, "")) {
    const index = alphabet.indexOf(char === "+" ? "-" : char === "/" ? "_" : char);
    if (index < 0) return null;
    value = (value << 6) | index;
    bits += 6;
    if (bits >= 8) {
      bits -= 8;
      text += String.fromCharCode((value >> bits) & 0xff);
    }
  }
  try {
    const claims = JSON.parse(decodeURIComponent(escapeBytes(text))) as Record<string, unknown>;
    return typeof claims.aal === "string" ? claims.aal : null;
  } catch {
    return null;
  }
}

/** Latin-1 bytes to %XX so decodeURIComponent reads them as UTF-8. */
function escapeBytes(bytes: string): string {
  let out = "";
  for (let i = 0; i < bytes.length; i += 1) {
    out += `%${bytes.charCodeAt(i).toString(16).padStart(2, "0")}`;
  }
  return out;
}

/** Thrown by a refresh when the person has turned codes on but this login never gave one. */
export class CodeRequiredError extends AuthError {}

export function refreshSession(
  config: SupabaseConfig,
  fetchFn: FetchLike,
  refreshToken: string,
  nowSeconds = Math.floor(Date.now() / 1000),
): Promise<Session> {
  return tokenAnswer(
    config,
    fetchFn,
    "refresh_token",
    { refresh_token: refreshToken },
    nowSeconds,
  ).then(({ session, totpFactorId }) => {
    if (totpFactorId && tokenAal(session.accessToken) !== "aal2") {
      throw new CodeRequiredError(
        "Two-step sign-in is now on for this account. Sign in again with your code to keep backing up.",
      );
    }
    return session;
  });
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
