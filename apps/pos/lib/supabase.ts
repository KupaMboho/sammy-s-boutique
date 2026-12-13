import { secureSessionStorage } from "./secureSessionStorage";
import { createClient } from "@supabase/supabase-js";
import type { Database } from "@sammys/db";

const url = process.env.EXPO_PUBLIC_SUPABASE_URL;
const anonKey = process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY;

if (!url || !anonKey) {
  throw new Error(
    "EXPO_PUBLIC_SUPABASE_URL and EXPO_PUBLIC_SUPABASE_ANON_KEY must be set — see .env.example. " +
      "There is no fallback value: a silently-wrong Supabase URL is worse than a loud crash.",
  );
}

/**
 * This is the network client only — it has no local store, no write queue and no
 * replay (DECISIONS.md ADR-001). The tablet's actual read/write path is local SQLite
 * via packages/sync's outbox, built in Phase 3. Nothing on the sell screen should call
 * this client directly for a write that needs to work offline.
 *
 * The session is stored via secureSessionStorage: SecureStore (Android Keystore)
 * where the native module exists, chunked to get past its ~2KB per-value limit,
 * falling back to AsyncStorage where it doesn't.
 *
 * This reverses ADR-010's original reasoning, which held that encrypting the
 * session bought little because the device identity is the lowest privilege in
 * the system. The security review found that wasn't true — a store-scoped
 * session could rewrite prices and staff — and the refresh token renews
 * indefinitely, so an unencrypted copy is durable API access, not just a
 * device. The privileges are now narrowed too (20260829120000), but the token
 * still reads customer PII and can post sales, which is worth a keystore.
 */
/**
 * Every request gets a deadline.
 *
 * React Native's fetch has no default timeout, so a request made on a dropping
 * connection can hang for as long as the OS keeps the socket — minutes, or
 * until the app is killed. That is not a slow request; it is a promise that
 * never settles, and three things downstream assume promises settle.
 *
 * The sync cycle takes a `runningRef` guard so two cycles never overlap and
 * releases it in a `finally`. A `finally` waits for the promise, so one hung
 * pull wedges that flag on forever: syncing stops completely, the indicator
 * stays on "Syncing", and only restarting the app clears it.
 *
 * The stock-in and stock-out screens await the network directly and show a
 * spinner until it answers. With nothing to answer, the spinner is permanent —
 * which is what "the app gets stuck" looks like from the counter.
 *
 * Thirty seconds is long enough for a large pull on a bad connection in a shop
 * with thick walls, and short enough that a cashier sees an error and retries
 * rather than assuming the tablet has died. An abort surfaces as a normal
 * network error, which every caller already handles.
 */
const REQUEST_TIMEOUT_MS = 30_000;

async function fetchWithTimeout(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

  // supabase-js passes its own signal for cancellable queries; honour it as
  // well as ours, or aborting a query would stop working.
  const caller = init?.signal;
  const onCallerAbort = () => controller.abort();
  if (caller) {
    if (caller.aborted) controller.abort();
    else caller.addEventListener("abort", onCallerAbort);
  }

  try {
    return await fetch(input, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timer);
    if (caller) caller.removeEventListener("abort", onCallerAbort);
  }
}

export const supabase = createClient<Database>(url, anonKey, {
  auth: {
    storage: secureSessionStorage,
    autoRefreshToken: true,
    persistSession: true,
    detectSessionInUrl: false,
  },
  global: { fetch: fetchWithTimeout },
});
