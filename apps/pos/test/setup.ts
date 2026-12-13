/**
 * React 19 refuses to flush state updates inside act() unless it is told the
 * environment supports it. Without this, a press handler runs but the re-render
 * never lands, and the assertion fails as though the component ignored the tap.
 */
declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean;
}
globalThis.IS_REACT_ACT_ENVIRONMENT = true;

/**
 * lib/supabase refuses to start without these and deliberately has no fallback
 * — a silently-wrong URL is worse than a crash. Tests never reach the network
 * (the client itself is stubbed), so these only satisfy that guard.
 */
process.env.EXPO_PUBLIC_SUPABASE_URL ??= "http://localhost/test-only";
process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY ??= "test-only-anon-key";

export {};
