/**
 * Two-step sign-in with an authenticator app (ADR-020). Optional for everyone; once
 * someone turns it on, the server refuses their data until this session has given a
 * code (supabase/migrations/…_mfa_enforcement.sql), so the screens here are the way
 * through, not the protection itself.
 */

import { supabase } from "./supabase";

/** A session that signed in with a password and still owes a code. */
export function needsCode(currentLevel: string | null, nextLevel: string | null): boolean {
  return currentLevel === "aal1" && nextLevel === "aal2";
}

/** Keeps the digits a person typed or pasted ("123 456" → "123456"), at most six. */
export function cleanCode(input: string): string {
  return input.replace(/\D/g, "").slice(0, 6);
}

export interface Assurance {
  readonly needsCode: boolean;
  /** The verified authenticator, if two-step sign-in is on. */
  readonly factorId: string | null;
}

export async function readAssurance(): Promise<Assurance> {
  const [level, factors] = await Promise.all([
    supabase.auth.mfa.getAuthenticatorAssuranceLevel(),
    supabase.auth.mfa.listFactors(),
  ]);
  if (level.error) throw level.error;
  if (factors.error) throw factors.error;
  return {
    needsCode: needsCode(level.data.currentLevel, level.data.nextLevel),
    factorId: factors.data.totp[0]?.id ?? null,
  };
}

const CODE_REFUSED = "That code didn't work. Check the time on your phone and try a fresh code.";

/** The second step of signing in. */
export async function verifySignInCode(factorId: string, code: string): Promise<void> {
  const { error } = await supabase.auth.mfa.challengeAndVerify({ factorId, code: cleanCode(code) });
  if (error) throw new Error(CODE_REFUSED);
}

export interface NewAuthenticator {
  readonly factorId: string;
  /** An SVG image as a data: URL, to scan. */
  readonly qrCode: string;
  /** The same key as text, for typing in by hand. */
  readonly secret: string;
}

/**
 * Starts turning two-step sign-in on. A half-finished earlier attempt is removed
 * first: unverified factors would otherwise pile up and clash on the name.
 */
export async function startAuthenticator(): Promise<NewAuthenticator> {
  const listed = await supabase.auth.mfa.listFactors();
  if (listed.error) throw listed.error;
  for (const factor of listed.data.all) {
    if (factor.status !== "verified") await supabase.auth.mfa.unenroll({ factorId: factor.id });
  }
  const { data, error } = await supabase.auth.mfa.enroll({
    factorType: "totp",
    friendlyName: "Sammy's Boutique",
    issuer: "Sammy's Boutique",
  });
  if (error) throw new Error("Could not start two-step sign-in. Try again.");
  return { factorId: data.id, qrCode: data.totp.qr_code, secret: data.totp.secret };
}

/** Finishes turning it on: the first code from the app proves the scan worked. */
export async function confirmAuthenticator(factorId: string, code: string): Promise<void> {
  await verifySignInCode(factorId, code);
}

/** Turns it off. Only possible from a session that has given a code. */
export async function removeAuthenticator(factorId: string): Promise<void> {
  const { error } = await supabase.auth.mfa.unenroll({ factorId });
  if (error)
    throw new Error("Could not turn off two-step sign-in. Sign out and in again, then retry.");
  // Drop the code-level session now rather than at the next refresh.
  await supabase.auth.refreshSession();
}
