import {
  PIN_MAX_ATTEMPTS,
  hashPin,
  needsRehash,
  pinLockoutMs,
  setPinRandomSource,
  verifyPin,
} from "@sammys/core";
import { getRandomBytes } from "expo-crypto";
import * as SecureStore from "expo-secure-store";

// Hermes has no Web Crypto, so bcrypt needs the platform CSPRNG for salts.
setPinRandomSource(getRandomBytes);

/**
 * The app-lock PIN (rule 8). The bcrypt hash and the failed-attempt counter live
 * in SecureStore (Android Keystore / iOS Keychain), not SQLite: they never sync,
 * and the counter must survive a force-quit or a guesser could reset it.
 */

const KEY_HASH = "sb.pin_hash";
const KEY_FAILED = "sb.pin_failed";
const KEY_LOCKED_UNTIL = "sb.pin_locked_until";
const KEY_BIOMETRICS = "sb.biometrics_enabled";

export async function hasPin(): Promise<boolean> {
  return (await SecureStore.getItemAsync(KEY_HASH)) !== null;
}

export async function setPin(pin: string): Promise<void> {
  await SecureStore.setItemAsync(KEY_HASH, hashPin(pin));
  await resetFailures();
}

export type UnlockResult =
  | { readonly ok: true }
  | { readonly ok: false; readonly attemptsLeft: number; readonly lockedUntil: number | null };

/** Milliseconds-since-epoch until which entry is locked, or null. */
export async function lockedUntil(now = Date.now()): Promise<number | null> {
  const raw = await SecureStore.getItemAsync(KEY_LOCKED_UNTIL);
  const until = raw === null ? null : Number(raw);
  return until !== null && Number.isFinite(until) && until > now ? until : null;
}

export async function tryUnlock(pin: string, now = Date.now()): Promise<UnlockResult> {
  const blockedUntil = await lockedUntil(now);
  if (blockedUntil !== null) return { ok: false, attemptsLeft: 0, lockedUntil: blockedUntil };

  const hash = await SecureStore.getItemAsync(KEY_HASH);
  if (hash === null) return { ok: false, attemptsLeft: 0, lockedUntil: null };

  if (await verifyPin(pin, hash)) {
    await resetFailures();
    if (needsRehash(hash)) await SecureStore.setItemAsync(KEY_HASH, hashPin(pin));
    return { ok: true };
  }

  const failed = Number((await SecureStore.getItemAsync(KEY_FAILED)) ?? "0") + 1;
  await SecureStore.setItemAsync(KEY_FAILED, String(failed));
  const lockMs = pinLockoutMs(failed);
  const until = lockMs > 0 ? now + lockMs : null;
  if (until !== null) await SecureStore.setItemAsync(KEY_LOCKED_UNTIL, String(until));
  return { ok: false, attemptsLeft: Math.max(0, PIN_MAX_ATTEMPTS - failed), lockedUntil: until };
}

/** Successful biometric unlock also clears PIN failures. */
export async function resetFailures(): Promise<void> {
  await SecureStore.deleteItemAsync(KEY_FAILED);
  await SecureStore.deleteItemAsync(KEY_LOCKED_UNTIL);
}

export async function biometricsEnabled(): Promise<boolean> {
  return (await SecureStore.getItemAsync(KEY_BIOMETRICS)) === "1";
}

export async function setBiometricsEnabled(enabled: boolean): Promise<void> {
  await SecureStore.setItemAsync(KEY_BIOMETRICS, enabled ? "1" : "0");
}
