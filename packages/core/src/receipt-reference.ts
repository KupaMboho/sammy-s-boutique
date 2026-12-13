/**
 * Offline receipt references.
 *
 * A sequential tax-invoice number cannot be generated offline, so the tablet prints
 * `EBC-{DEVICE_CODE}-{YYMMDD}-{seq}` immediately and the server assigns the
 * authoritative sequential number on sync (BRIEF §5.2). Both are shown in admin.
 */

export interface ReceiptReferenceParts {
  readonly deviceCode: string;
  readonly occurredAt: Date;
  readonly localSequence: number;
}

const DEVICE_CODE_PATTERN = /^[A-Z0-9]{2,8}$/;

export function formatReceiptReference(parts: ReceiptReferenceParts, timeZone = "Africa/Johannesburg"): string {
  if (!DEVICE_CODE_PATTERN.test(parts.deviceCode)) {
    throw new RangeError(
      `deviceCode must be 2-8 uppercase alphanumerics, got "${parts.deviceCode}"`,
    );
  }
  if (!Number.isInteger(parts.localSequence) || parts.localSequence < 1) {
    throw new RangeError(`localSequence must be a positive integer, got ${parts.localSequence}`);
  }

  const formatted = new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "2-digit",
    month: "2-digit",
    day: "2-digit",
  }).format(parts.occurredAt);

  // en-CA gives YY-MM-DD; the reference wants YYMMDD.
  const yymmdd = formatted.replaceAll("-", "");
  const sequence = String(parts.localSequence).padStart(4, "0");

  return `EBC-${parts.deviceCode}-${yymmdd}-${sequence}`;
}

const REFERENCE_PATTERN = /^EBC-([A-Z0-9]{2,8})-(\d{6})-(\d{4,})$/;

/**
 * The YYMMDD stamp a reference issued at this instant would carry.
 *
 * Exported so a caller can ask "which trading day is this?" using exactly the
 * rule the reference itself uses. Asking in UTC instead put the two out of
 * step for the two hours after midnight in Johannesburg, which is long enough
 * to hand out a sequence that has already been used.
 */
export function saDayStamp(at: Date, timeZone = "Africa/Johannesburg"): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "2-digit",
    month: "2-digit",
    day: "2-digit",
  })
    .format(at)
    .replaceAll("-", "");
}

/**
 * The sequence a reference carries, if it belongs to this device on this day.
 *
 * Zero for anything else — another device, another day, or a reference this
 * build cannot parse (a void carries a `-VOID` suffix, for instance). Zero is
 * the right answer for all of them: they must not raise the next sequence,
 * because they do not occupy a number on this device's day.
 */
export function receiptReferenceSequence(
  reference: string | null | undefined,
  deviceCode: string,
  dayStamp: string,
): number {
  if (!reference) return 0;
  const parsed = REFERENCE_PATTERN.exec(reference);
  if (!parsed) return 0;
  const [, code = "", yymmdd = "", sequence = ""] = parsed;
  if (code !== deviceCode || yymmdd !== dayStamp) return 0;
  const value = Number.parseInt(sequence, 10);
  return Number.isFinite(value) && value > 0 ? value : 0;
}

export function parseReceiptReference(reference: string): ReceiptReferenceParts | null {
  const match = REFERENCE_PATTERN.exec(reference);
  if (!match) return null;

  const [, deviceCode = "", yymmdd = "", sequence = ""] = match;
  const year = 2000 + Number.parseInt(yymmdd.slice(0, 2), 10);
  const month = Number.parseInt(yymmdd.slice(2, 4), 10);
  const day = Number.parseInt(yymmdd.slice(4, 6), 10);

  return {
    deviceCode,
    occurredAt: new Date(Date.UTC(year, month - 1, day)),
    localSequence: Number.parseInt(sequence, 10),
  };
}

/**
 * Device clock drift beyond this warrants warning the cashier on sync (BRIEF §5.2) —
 * receipts show device time, so a badly-set clock prints a wrong date on a tax document.
 */
export const CLOCK_DRIFT_WARNING_MS = 5 * 60 * 1000;

export function hasClockDrift(deviceNow: Date, serverNow: Date): boolean {
  return Math.abs(deviceNow.getTime() - serverNow.getTime()) > CLOCK_DRIFT_WARNING_MS;
}
