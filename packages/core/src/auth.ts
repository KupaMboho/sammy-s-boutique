/**
 * App-lock PIN hashing/verification and Supabase sign-in error wording.
 *
 * Sammy is the only user, so there are no staff roles: the PIN protects a personal
 * phone (rule 8), verified locally so unlock works offline. Kept from the EBC POS.
 *
 * bcryptjs (pure JS, no native module): runs identically on Hermes and in Vitest.
 */

import bcrypt from "bcryptjs";

const PIN_PATTERN = /^\d{4,6}$/;

/**
 * bcrypt work factor. Pure-JS bcrypt at cost 10 took 1.5-3.5 s per unlock on a
 * budget Android tablet (EBC ADR-013). A 4-6 digit PIN's own entropy is the binding
 * constraint, so cost 8 costs little real resistance; lockout does the defending.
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

/** Returns `length` cryptographically secure random bytes. */
export type RandomBytesSource = (length: number) => ArrayLike<number>;

/**
 * Gives bcrypt a secure random source for salts. bcryptjs looks for Node's crypto
 * or `self.crypto.getRandomValues`; Hermes on a release Android build has neither,
 * so `hashPin` threw and PIN setup silently did nothing. The app passes the
 * platform CSPRNG (expo-crypto) here before any PIN is hashed. Used only when the
 * built-in sources are missing, so Node/Vitest keep using `crypto.randomBytes`.
 */
export function setPinRandomSource(source: RandomBytesSource): void {
  bcrypt.setRandomFallback((length: number) => Array.from(source(length)));
}

/** Hashes a PIN for storage in the device's secure store. Never store or transmit the raw PIN. */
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

/**
 * 30 s, 1 min, 5 min, 15 min, then 1 hour per wrong try. At the old 5-minute cap a
 * 4-digit PIN fell to patient guessing in weeks; at 1 hour it takes months, while
 * a few genuine mistypes still cost only seconds.
 */
const PIN_LOCKOUT_STEPS_MS = [30_000, 60_000, 300_000, 900_000, 3_600_000] as const;

/**
 * How long PIN entry stays locked after `failedAttempts` consecutive failures,
 * in ms; 0 means not locked.
 *
 * A 4-6 digit PIN is guessable by hand given unlimited tries, and nothing else
 * in the app rate-limits that (BRIEF §5.3 requires the PIN gate but never says
 * what happens when it is attacked). Escalating rather than permanent: a
 * genuine mistype in front of a client must not lock Sammy out of her own app, so this costs a
 * real attacker time while staying recoverable by waiting.
 */
export function pinLockoutMs(failedAttempts: number): number {
  if (!Number.isInteger(failedAttempts) || failedAttempts < PIN_MAX_ATTEMPTS) return 0;
  const step = Math.min(failedAttempts - PIN_MAX_ATTEMPTS, PIN_LOCKOUT_STEPS_MS.length - 1);
  return PIN_LOCKOUT_STEPS_MS[step]!;
}

/* ------------------------------------------------------------------------ */
/* Website passwords                                                         */
/* ------------------------------------------------------------------------ */

/**
 * The server's rule (supabase/config.toml: minimum_password_length = 8,
 * password_requirements = "letters_digits"), checked first so people get a plain
 * answer instead of the server's refusal. The staff-login function repeats it.
 */
export const PASSWORD_MIN_LENGTH = 8;
export const PASSWORD_HINT = "At least 8 characters, with letters and numbers";

/** Why a new website password would be refused, or null when it is fine. */
export function passwordProblem(password: string): string | null {
  if (password.length < PASSWORD_MIN_LENGTH) {
    return `Use at least ${PASSWORD_MIN_LENGTH} characters.`;
  }
  if (!/[A-Za-z]/.test(password) || !/\d/.test(password)) {
    return "Use letters and numbers together.";
  }
  return null;
}

/* ------------------------------------------------------------------------ */
/* Sign-in error messages                                                    */
/* ------------------------------------------------------------------------ */

/** The one answer given for every failed credential attempt, whatever the real reason. */
export const SIGN_IN_FAILED_MESSAGE =
  "Those details didn't work. Check the email and password and try again.";

/** The neutral reply the reset form gives whether or not the address has an account. */
export const PASSWORD_RESET_SENT_MESSAGE =
  "If that address has an account, a reset link is on its way.";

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

  if (
    error.status === 429 ||
    error.code === "over_request_rate_limit" ||
    error.code === "over_email_send_rate_limit"
  ) {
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
