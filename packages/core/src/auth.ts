/**
 * Staff PIN hashing/verification and the manager-override capability map.
 *
 * Shared-tablet auth pattern (BRIEF §5.3): the device authenticates once with a
 * long-lived account; individual cashiers unlock with a 4-6 digit PIN, hashed and
 * synced to the device, verified locally so it works offline. This module is the
 * "verified locally" half — pure, no network, no framework import.
 *
 * bcryptjs (pure JS, no native module) rather than a native Argon2/bcrypt binding —
 * "prefer the platform" (CLAUDE.md): it runs identically in the RN JS runtime, the
 * admin web app, and Node/Vitest with zero extra native compilation step, while still
 * being the algorithm the brief names.
 */

import bcrypt from "bcryptjs";

const PIN_PATTERN = /^\d{4,6}$/;

/**
 * bcrypt work factor for PIN hashes (ADR-013, lowered from 10).
 *
 * bcryptjs is pure JS, and on Hermes on the counter tablet (Lenovo TB-X606X)
 * cost 10 took 1.5-3.5s per unlock — long enough that cashiers noticed it on
 * every single unlock, on the hot path, many times a shift.
 *
 * The security trade is smaller than the number suggests. The cost factor
 * protects the *hash* against offline brute force, but a 4-6 digit PIN has
 * only 10^4-10^6 possible values: an attacker holding the hash cracks that in
 * seconds to minutes at cost 10 just as at cost 8. The PIN's own entropy is
 * the binding constraint, not the work factor, so buying ~4x on a
 * many-times-a-day interaction costs very little real resistance. What
 * actually defends this is limiting exposure of the hash (RLS, device-scoped
 * sync) and rate-limiting guesses — see `pinLockout` below.
 */
const SALT_ROUNDS = 8;

export class PinFormatError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "PinFormatError";
  }
}

function assertPinFormat(pin: string): void {
  if (!PIN_PATTERN.test(pin)) {
    throw new PinFormatError("PIN must be 4-6 digits");
  }
}

/** Hashes a PIN for storage in `staff.pin_hash`. Never store or transmit the raw PIN. */
export function hashPin(pin: string): string {
  assertPinFormat(pin);
  return bcrypt.hashSync(pin, SALT_ROUNDS);
}

/**
 * Verifies a PIN entered at the counter against the synced hash. Runs entirely
 * on-device — no network call, so PIN unlock works with the device offline.
 *
 * Async, using bcryptjs's callback/promise API rather than compareSync: bcryptjs
 * is pure JS with no native binding, and on Hermes (React Native's JS engine) a
 * synchronous compare at 10 salt rounds is slow enough to block the JS thread —
 * on the tablet hardware this targets (Lenovo TB-X606X), long enough to freeze
 * all touch handling mid-PIN-entry. bcryptjs's async compare chunks the work via
 * setImmediate instead of running it in one blocking pass, so the UI stays
 * responsive while it verifies.
 */
export function verifyPin(pin: string, hash: string): Promise<boolean> {
  if (!PIN_PATTERN.test(pin)) return Promise.resolve(false);
  return bcrypt.compare(pin, hash);
}

/**
 * True when `hash` was produced at a higher work factor than we now use, so the
 * caller should transparently re-save it at the current cost after a successful
 * verify (ADR-013). bcrypt embeds its cost in the hash itself, so an existing
 * hash keeps its original cost — and stays slow — until it is replaced.
 *
 * Returns false for anything unparseable rather than throwing: a malformed hash
 * is already going to fail verification, and this is only ever consulted on the
 * success path, so it must never be the thing that breaks an unlock.
 */
export function needsRehash(hash: string): boolean {
  const cost = bcryptCost(hash);
  return cost !== null && cost > SALT_ROUNDS;
}

function bcryptCost(hash: string): number | null {
  // Format: $2<variant>$<cost>$<22-char salt><31-char digest>
  const match = /^\$2[abxy]?\$(\d{2})\$/.exec(hash);
  if (!match) return null;
  const cost = Number.parseInt(match[1]!, 10);
  return Number.isFinite(cost) ? cost : null;
}

/** How many consecutive wrong PINs before entry is locked for that staff member. */
export const PIN_MAX_ATTEMPTS = 5;

const PIN_LOCKOUT_STEPS_MS = [30_000, 60_000, 300_000] as const;

/**
 * How long PIN entry stays locked after `failedAttempts` consecutive failures,
 * in ms; 0 means not locked.
 *
 * A 4-6 digit PIN is guessable by hand given unlimited tries, and nothing else
 * in the app rate-limits that (BRIEF §5.3 requires the PIN gate but never says
 * what happens when it is attacked). Escalating rather than permanent: a
 * cashier who genuinely mistypes five times during a graduation-day queue must
 * not be locked out of the till until a manager can be found, so this costs a
 * real attacker time while staying recoverable by waiting.
 */
export function pinLockoutMs(failedAttempts: number): number {
  if (!Number.isInteger(failedAttempts) || failedAttempts < PIN_MAX_ATTEMPTS) return 0;
  const step = Math.min(failedAttempts - PIN_MAX_ATTEMPTS, PIN_LOCKOUT_STEPS_MS.length - 1);
  return PIN_LOCKOUT_STEPS_MS[step]!;
}

export type StaffRole = "owner" | "manager" | "cashier";

/**
 * Actions gated behind a manager PIN per BRIEF §5.3, plus the admin-portal-only
 * settings actions that only make sense for owner/manager (BRIEF §7.2). Every
 * override writes an audit_log row with actor, reason and before/after — this map
 * only decides who is *allowed* to trigger that write, not what gets recorded.
 */
export type PermissionedAction =
  | "ring_up_sale"
  | "ring_up_hire"
  | "process_return"
  | "void_line"
  | "void_sale"
  | "refund"
  | "price_override"
  | "discount_above_threshold"
  | "stock_adjustment"
  | "transfer_stock_out"
  | "deposit_forfeit"
  | "cancel_order"
  | "shift_close_over_variance"
  | "edit_store_settings"
  | "edit_hire_policy"
  | "edit_damage_fee_tiers"
  | "manage_staff"
  | "manage_catalogue";

const CASHIER_ACTIONS: ReadonlySet<PermissionedAction> = new Set([
  "ring_up_sale",
  "ring_up_hire",
  "process_return",
]);

const MANAGER_ACTIONS: ReadonlySet<PermissionedAction> = new Set([
  ...CASHIER_ACTIONS,
  "void_line",
  "void_sale",
  "refund",
  "price_override",
  "discount_above_threshold",
  "stock_adjustment",
  "transfer_stock_out",
  "deposit_forfeit",
  "cancel_order",
  "shift_close_over_variance",
  "edit_hire_policy",
  "edit_damage_fee_tiers",
  "manage_catalogue",
]);

const OWNER_ACTIONS: ReadonlySet<PermissionedAction> = new Set([
  ...MANAGER_ACTIONS,
  "edit_store_settings",
  "manage_staff",
]);

const ACTIONS_BY_ROLE: Record<StaffRole, ReadonlySet<PermissionedAction>> = {
  cashier: CASHIER_ACTIONS,
  manager: MANAGER_ACTIONS,
  owner: OWNER_ACTIONS,
};

/**
 * A typed capability map, not a runtime-editable permissions matrix (DECISIONS.md
 * ADR-004) — two staff members don't need one, and this is reviewable in a diff
 * instead of being a settings screen that can be misconfigured.
 */
export function canPerform(role: StaffRole, action: PermissionedAction): boolean {
  return ACTIONS_BY_ROLE[role].has(action);
}

/** True if `role` can approve an action that `requestingRole` cannot — the manager-PIN gate. */
export function needsApproval(requestingRole: StaffRole, action: PermissionedAction): boolean {
  return !canPerform(requestingRole, action);
}

/* ------------------------------------------------------------------------ */
/* Sign-in error messages                                                    */
/* ------------------------------------------------------------------------ */

/** The one answer given for every failed credential attempt, whatever the real reason. */
export const SIGN_IN_FAILED_MESSAGE = "Those details didn't work. Check the email and password and try again.";

/** The neutral reply the reset form gives whether or not the address has an account. */
export const PASSWORD_RESET_SENT_MESSAGE = "If that address has an account, a reset link is on its way.";

/** Shape of a Supabase Auth error, named structurally so this file imports no framework. */
export interface SignInErrorLike {
  readonly code?: string | undefined;
  readonly status?: number | undefined;
  readonly message?: string | undefined;
}

/**
 * GoTrue error codes that tell an unauthenticated visitor an account *exists* —
 * you only get "confirm your email" or "you are banned" for an address that is
 * registered. Shown verbatim, the sign-in form becomes an oracle: type an
 * address, read whether the business employs that person.
 *
 * Kept as codes rather than message text because GoTrue's wording changes
 * between releases while these codes do not.
 */
const ACCOUNT_REVEALING_CODES = new Set([
  "email_not_confirmed",
  "phone_not_confirmed",
  "user_banned",
  "invalid_credentials",
  "email_address_invalid",
  "user_not_found",
  "no_authorization",
]);

/**
 * What to show a visitor when sign-in fails.
 *
 * Everything about *why* the credentials were rejected collapses into one
 * message, so a wrong password and an address with no account are
 * indistinguishable. Two kinds of failure survive, because neither says
 * anything about whether an account exists and both leave the user stuck if
 * hidden:
 *
 *   - rate limiting (429) — "try again shortly" is the only useful advice, and
 *     it is returned for the attempt, not for the identity;
 *   - anything with no HTTP status at all, which is a network or configuration
 *     failure that never reached the auth server.
 *
 * Note this narrows what the *screen* says; it cannot narrow what an attacker
 * measures. Response timing and GoTrue's own rate-limit behaviour still differ
 * slightly, and closing that is the auth server's job, not the form's.
 */
export function signInErrorMessage(error: SignInErrorLike | null | undefined): string | null {
  if (!error) return null;

  if (error.status === 429 || error.code === "over_request_rate_limit" || error.code === "over_email_send_rate_limit") {
    return "Too many attempts. Wait a minute and try again.";
  }

  // No status means the request never reached the auth server — a dead network
  // or a misconfigured URL. Saying "check your password" there sends the user
  // hunting for the wrong problem.
  if (error.status === undefined && !ACCOUNT_REVEALING_CODES.has(error.code ?? "")) {
    return "Could not reach the server. Check your connection and try again.";
  }

  return SIGN_IN_FAILED_MESSAGE;
}
