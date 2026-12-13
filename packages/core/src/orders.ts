/**
 * Order domain logic (Phase 6 — custom manufacture, courier delivery,
 * institution bulk). Deliberately thin: OQ13/14/15/16 already settled every
 * business rule this domain needs, so there's nothing to guess here — just
 * the "derive, don't mutate" projection every other synced running total in
 * this app already needs (stock levels, hire_lines, and now orders).
 */

import type { Cents } from "./money";

/** OQ13: courier delivery fee floor, R110.00 — mirrors deliveries_fee_ck. */
export const MIN_DELIVERY_FEE_CENTS: Cents = 11_000;

export interface OrderSyncedState {
  readonly id: string;
  readonly quoteTotalCents: Cents;
  readonly depositPaidCents: Cents;
}

export interface UnsyncedAccountPayment {
  readonly orderId: string;
  readonly amountCents: Cents;
}

export interface ProjectedOrder extends OrderSyncedState {
  readonly balanceDueCents: Cents;
}

/**
 * `orders.deposit_paid_cents` is server-trigger-derived from account_payments
 * (ebc.apply_account_payment()) — the tablet replays its own not-yet-synced
 * payments over the last-synced snapshot rather than ever writing the total
 * directly, the same shape `stock.ts`'s projectStockLevel and `deposits.ts`'s
 * projectHireLineOutstanding already use for their own running totals.
 */
export function projectOrderDepositPaid(
  synced: OrderSyncedState,
  unsyncedPayments: readonly UnsyncedAccountPayment[],
): ProjectedOrder {
  const depositPaidCents =
    synced.depositPaidCents + unsyncedPayments.filter((p) => p.orderId === synced.id).reduce((sum, p) => sum + p.amountCents, 0);
  return { ...synced, depositPaidCents, balanceDueCents: synced.quoteTotalCents - depositPaidCents };
}
