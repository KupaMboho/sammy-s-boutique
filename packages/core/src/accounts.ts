/**
 * Lay-bys and credit sales (ADR-016): what a customer owes, how a payment is
 * applied, and the balance message for WhatsApp.
 *
 * A balance is always derived (never stored):
 *   balance = sale total − refunds − Σ payments (deposits and part-payments; a
 *   refund paid out is a negative payment).
 * Positive means the customer owes Sammy.
 */

import { type Cents, assertNonNegative, formatUsd } from "./money";
import { type PaymentMethod } from "./payments";
import { daysBetween, formatDay } from "./period";

export type AccountKind = "layby" | "credit";

export const ACCOUNT_KIND_LABELS: Record<AccountKind, string> = {
  layby: "Lay-by",
  credit: "Credit",
};

export class AccountError extends Error {
  override name = "AccountError";
}

export function accountBalance(input: {
  readonly totalCents: Cents;
  readonly refundedCents: Cents;
  readonly paidCents: Cents;
}): Cents {
  return input.totalCents - input.refundedCents - input.paidCents;
}

export interface PartPaymentEntry {
  readonly method: PaymentMethod;
  /** What Sammy keeps. Part-payments give no change: she enters what she took. */
  readonly amountCents: Cents;
  readonly reference?: string | null;
}

export interface PartPayment {
  readonly method: PaymentMethod;
  readonly amountCents: Cents;
  readonly reference: string | null;
}

/**
 * Merges a deposit or part-payment into one row per method and guards against
 * overpaying: together they may not exceed the balance. Zero is allowed (a lay-by
 * with no deposit, a credit sale with nothing paid yet).
 */
export function planPartPayment(
  balanceCents: Cents,
  entries: readonly PartPaymentEntry[],
): PartPayment[] {
  const merged = new Map<PaymentMethod, { amount: Cents; reference: string | null }>();
  for (const e of entries) {
    assertNonNegative(e.amountCents, `${e.method} amount`);
    if (e.amountCents === 0) continue;
    const prev = merged.get(e.method);
    merged.set(e.method, {
      amount: (prev?.amount ?? 0) + e.amountCents,
      reference: prev?.reference ?? (e.reference?.trim() || null),
    });
  }
  const total = [...merged.values()].reduce((s, m) => s + m.amount, 0);
  if (total > Math.max(balanceCents, 0)) {
    throw new AccountError(
      `That's ${formatUsd(total - Math.max(balanceCents, 0))} more than what's owed (${formatUsd(Math.max(balanceCents, 0))})`,
    );
  }
  return [...merged.entries()].map(([method, m]) => ({
    method,
    amountCents: m.amount,
    reference: m.reference,
  }));
}

export interface OpenDebt {
  readonly saleId: string;
  readonly openedAt: string;
  readonly balanceCents: Cents;
}

/**
 * Spreads one payment from a customer across what they owe, oldest first. Refuses
 * more than the total owed (overpayment guard) and anything not positive.
 */
export function allocatePayment(
  debts: readonly OpenDebt[],
  amountCents: Cents,
): { readonly saleId: string; readonly amountCents: Cents }[] {
  assertNonNegative(amountCents, "payment");
  if (amountCents === 0) throw new AccountError("Enter how much they paid");
  const open = debts
    .filter((d) => d.balanceCents > 0)
    .sort((a, b) =>
      a.openedAt === b.openedAt
        ? a.saleId.localeCompare(b.saleId)
        : a.openedAt.localeCompare(b.openedAt),
    );
  const owed = open.reduce((s, d) => s + d.balanceCents, 0);
  if (amountCents > owed) {
    throw new AccountError(
      `That's ${formatUsd(amountCents - owed)} more than they owe (${formatUsd(owed)})`,
    );
  }
  const out: { saleId: string; amountCents: Cents }[] = [];
  let left = amountCents;
  for (const d of open) {
    if (left === 0) break;
    const take = Math.min(left, d.balanceCents);
    out.push({ saleId: d.saleId, amountCents: take });
    left -= take;
  }
  return out;
}

/**
 * How much of a refund is handed back as money. A return first comes off what the
 * customer still owes; only what they had overpaid after that is paid out.
 * On an ordinary paid sale the balance is 0, so the whole refund is paid out.
 */
export function refundPayout(balanceBeforeCents: Cents, refundCents: Cents): Cents {
  assertNonNegative(refundCents, "refund");
  return Math.max(0, refundCents - Math.max(0, balanceBeforeCents));
}

/** A lay-by can be handed over once it is paid in full. */
export function canCompleteLayby(balanceCents: Cents): boolean {
  return balanceCents <= 0;
}

/**
 * Cancelling a lay-by: Sammy decides how much of what was paid to give back
 * (OQ15: her deposit policy). What she keeps is income (ADR-016).
 */
export function planLaybyCancel(
  paidCents: Cents,
  refundCents: Cents,
): { readonly refundCents: Cents; readonly keptCents: Cents } {
  assertNonNegative(refundCents, "refund");
  if (refundCents > paidCents) {
    throw new AccountError(`They have only paid ${formatUsd(paidCents)}`);
  }
  return { refundCents, keptCents: paidCents - refundCents };
}

/** Overdue: past its due date (Harare dates) with money still owed. */
export function isOverdue(dueDate: string | null, today: string, balanceCents: Cents): boolean {
  return dueDate !== null && balanceCents > 0 && daysBetween(dueDate, today) > 0;
}

export interface StatementItem {
  readonly receiptNo: string;
  readonly kind: AccountKind;
  /** Harare date the lay-by or credit sale was opened. */
  readonly openedOn: string;
  readonly totalCents: Cents;
  readonly paidCents: Cents;
  readonly balanceCents: Cents;
  readonly dueDate: string | null;
}

/** The balance message Sammy sends on WhatsApp. Plain text, no links. */
export function balanceMessage(input: {
  readonly customerName: string;
  readonly businessName: string;
  readonly items: readonly StatementItem[];
}): string {
  const open = input.items.filter((i) => i.balanceCents > 0);
  const total = open.reduce((s, i) => s + i.balanceCents, 0);
  const lines = [`Hi ${input.customerName},`, ""];
  if (open.length === 0) {
    lines.push(`You're all paid up with ${input.businessName}. Thank you!`);
    return lines.join("\n");
  }
  lines.push(`Here's what's still open with ${input.businessName}:`, "");
  for (const i of open) {
    const due = i.dueDate ? `, due ${formatDay(i.dueDate)}` : "";
    lines.push(
      `• ${ACCOUNT_KIND_LABELS[i.kind]} ${i.receiptNo} (${formatDay(i.openedOn)}): ${formatUsd(i.totalCents)}, paid ${formatUsd(i.paidCents)}, *${formatUsd(i.balanceCents)} to pay*${due}`,
    );
  }
  lines.push("", `*Total to pay: ${formatUsd(total)}*`);
  lines.push("", "Thank you!");
  return lines.join("\n");
}
