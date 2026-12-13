/**
 * Split payments and cash change.
 *
 * Sammy types what she received per method. For card, EcoCash and transfers that
 * is the amount paid. For cash it is the note(s) handed over: cash covers whatever
 * the other methods did not, and the rest is change. Non-cash methods can never be
 * "overpaid": there is no change on an EcoCash transfer.
 */

import { type Cents, assertNonNegative } from "./money";

export const PAYMENT_METHODS = ["cash", "ecocash", "card", "bank_transfer", "other"] as const;
export type PaymentMethod = (typeof PAYMENT_METHODS)[number];

export const PAYMENT_METHOD_LABELS: Record<PaymentMethod, string> = {
  cash: "Cash",
  ecocash: "EcoCash",
  card: "Card",
  bank_transfer: "Bank transfer",
  other: "Other",
};

export function isPaymentMethod(value: string): value is PaymentMethod {
  return (PAYMENT_METHODS as readonly string[]).includes(value);
}

export interface TenderEntry {
  readonly method: PaymentMethod;
  /** For cash: the amount handed over. For anything else: the amount paid. */
  readonly amountCents: Cents;
  readonly reference?: string | null;
}

export interface SettledPayment {
  readonly method: PaymentMethod;
  /** What this payment contributes to the sale (cash: net of change). */
  readonly amountCents: Cents;
  readonly tenderedCents: Cents | null;
  readonly changeCents: Cents | null;
  readonly reference: string | null;
}

export type Settlement =
  | {
      readonly ok: true;
      readonly payments: readonly SettledPayment[];
      readonly changeCents: Cents;
    }
  | { readonly ok: false; readonly reason: "underpaid"; readonly shortfallCents: Cents }
  | { readonly ok: false; readonly reason: "non_cash_overpaid"; readonly excessCents: Cents }
  | { readonly ok: false; readonly reason: "cash_not_needed"; readonly cashCents: Cents };

export function settleTenders(totalCents: Cents, entries: readonly TenderEntry[]): Settlement {
  assertNonNegative(totalCents, "totalCents");
  for (const entry of entries) assertNonNegative(entry.amountCents, `${entry.method} amount`);

  // One row per method, in the order first entered; zero rows are dropped.
  const merged = new Map<PaymentMethod, { amount: Cents; reference: string | null }>();
  for (const entry of entries) {
    if (entry.amountCents === 0) continue;
    const prev = merged.get(entry.method);
    merged.set(entry.method, {
      amount: (prev?.amount ?? 0) + entry.amountCents,
      reference: prev?.reference ?? entry.reference?.trim() ?? null,
    });
  }

  let nonCash = 0;
  for (const [method, { amount }] of merged) if (method !== "cash") nonCash += amount;
  const cashTendered = merged.get("cash")?.amount ?? 0;

  if (nonCash > totalCents) {
    return { ok: false, reason: "non_cash_overpaid", excessCents: nonCash - totalCents };
  }
  const cashDue = totalCents - nonCash;
  if (cashTendered < cashDue) {
    return { ok: false, reason: "underpaid", shortfallCents: cashDue - cashTendered };
  }
  if (cashDue === 0 && cashTendered > 0) {
    return { ok: false, reason: "cash_not_needed", cashCents: cashTendered };
  }

  const changeCents = cashTendered - cashDue;
  const payments: SettledPayment[] = [];
  for (const [method, { amount, reference }] of merged) {
    payments.push(
      method === "cash"
        ? {
            method,
            amountCents: cashDue,
            tenderedCents: cashTendered,
            changeCents,
            reference: null,
          }
        : { method, amountCents: amount, tenderedCents: null, changeCents: null, reference },
    );
  }
  return { ok: true, payments, changeCents };
}

/** USD notes in use: suggestions round the amount due up to $5, $10, $20, $50, $100. */
const NOTE_STEPS: readonly Cents[] = [500, 1_000, 2_000, 5_000, 10_000];

/** Quick-cash buttons: the exact amount, then up to three likely notes above it. */
export function quickCashOptions(dueCents: Cents): readonly Cents[] {
  assertNonNegative(dueCents, "dueCents");
  if (dueCents === 0) return [];
  const above = NOTE_STEPS.map((step) => Math.ceil(dueCents / step) * step).filter(
    (amount) => amount > dueCents,
  );
  return [dueCents, ...Array.from(new Set(above)).slice(0, 3)];
}

/** The method that took the most money: the default for handing a refund back. */
export function mainPaymentMethod(
  payments: readonly { readonly method: PaymentMethod; readonly amountCents: Cents }[],
): PaymentMethod {
  const totals = new Map<PaymentMethod, Cents>();
  for (const p of payments) totals.set(p.method, (totals.get(p.method) ?? 0) + p.amountCents);
  let best: PaymentMethod = "cash";
  let bestAmount = 0;
  for (const [method, amount] of totals) {
    if (amount > bestAmount) {
      best = method;
      bestAmount = amount;
    }
  }
  return best;
}
