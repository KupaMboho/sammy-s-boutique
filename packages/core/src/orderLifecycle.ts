/**
 * The order lifecycle: which status may follow which, and what has to be true
 * before it can.
 *
 * Orders are the one long-running thing in this system. A counter sale is
 * immutable the moment it commits (rule 5), but an order lives for weeks —
 * quoted, confirmed, made, handed over — so its status is genuinely mutable and
 * therefore genuinely able to go wrong. This module is the guard: transitions
 * are a fixed graph, not a free-form status field a UI can set to anything.
 *
 * Deliberately pure and separate from the screen. "Can this be marked ready?"
 * is a business rule with money attached (an order must not be handed over
 * unpaid), not a rendering concern.
 */

import type { Cents } from "./money";

export type OrderStatus =
  | "quoted"
  | "confirmed"
  | "in_production"
  | "ready"
  | "collected"
  | "dispatched"
  | "completed"
  | "cancelled";

export type OrderType = "custom_manufacture" | "courier_delivery" | "institution_bulk" | "lay_buy";

/**
 * Whether this kind of order is moved along by changing its status.
 *
 * Every type is, except a lay-buy. A lay-buy leaves the shop through Collect
 * at the till, which does three things a status change does not: it releases
 * the stock hold, it raises a real sale so the instalments stop being money
 * held on the customer's behalf, and it prints a receipt.
 *
 * Marking one "collected" instead would hand over the gown with none of that.
 * The hold would stay, so the gown is unavailable for ever; no sale exists, so
 * the money stays a liability and never reaches a report; and the Collect
 * button then disappears, because it is offered only while the order is not
 * yet collected. There is no way back from it.
 */
export function usesStatusFlow(type: OrderType): boolean {
  return type !== "lay_buy";
}

/**
 * Where each status may go next.
 *
 * `collected` and `dispatched` are two ways of leaving the shop, not a
 * sequence: a courier order is dispatched, everything else is collected. Both
 * lead to `completed`. Cancellation is available right up until the goods
 * leave — after that a return/refund is the correct instrument, not a status
 * change that would quietly erase the fact it ever went out.
 */
const TRANSITIONS: Record<OrderStatus, readonly OrderStatus[]> = {
  quoted: ["confirmed", "cancelled"],
  confirmed: ["in_production", "ready", "cancelled"],
  in_production: ["ready", "cancelled"],
  ready: ["collected", "dispatched", "cancelled"],
  collected: ["completed"],
  dispatched: ["completed"],
  completed: [],
  cancelled: [],
};

export interface OrderState {
  readonly status: OrderStatus;
  readonly type: OrderType;
  readonly quoteTotalCents: Cents;
  readonly depositPaidCents: Cents;
  /** Institution orders are invoiced on 30-day terms (OQ14), so they may leave unpaid. */
  readonly paymentTermsDays: number | null;
}

export type TransitionResult =
  | { readonly kind: "ok" }
  | { readonly kind: "blocked"; readonly reason: string };

export function allowedNextStatuses(status: OrderStatus): readonly OrderStatus[] {
  return TRANSITIONS[status];
}

export function isTerminal(status: OrderStatus): boolean {
  return TRANSITIONS[status].length === 0;
}

/** What's still owed on the order. */
export function outstandingCents(order: OrderState): Cents {
  return Math.max(0, order.quoteTotalCents - order.depositPaidCents);
}

/**
 * Whether an order may move to `next`, and if not, why — phrased for the
 * cashier rather than the developer, because this text is what they'll read.
 *
 * The one money rule enforced here: goods don't leave the shop against an
 * unpaid balance, unless the customer is on account terms (OQ14 — institutions
 * are invoiced at 30 days, so leaving with a balance is the whole point). A
 * manager can still override it; this decides whether asking is required, not
 * whether it's possible.
 */
export function canTransition(order: OrderState, next: OrderStatus): TransitionResult {
  // Checked before the graph, because the graph would happily allow
  // ready -> collected on a lay-buy that is paid off. Cancelling stays open:
  // a customer may change their mind, and that is a real ending.
  if (!usesStatusFlow(order.type) && next !== "cancelled") {
    return {
      kind: "blocked",
      reason: "A lay-buy is handed over with Collect at the till, not by changing its status.",
    };
  }

  if (!TRANSITIONS[order.status].includes(next)) {
    return {
      kind: "blocked",
      reason: isTerminal(order.status)
        ? `This order is ${order.status} — it can't be changed.`
        : `An order can't go from ${order.status} to ${next}.`,
    };
  }

  const leavingTheShop = next === "collected" || next === "dispatched";
  const onAccount = order.paymentTermsDays !== null;
  const owing = outstandingCents(order);

  if (leavingTheShop && owing > 0 && !onAccount) {
    return {
      kind: "blocked",
      reason: `${formatOwing(owing)} is still owing on this order.`,
    };
  }

  return { kind: "ok" };
}

function formatOwing(cents: Cents): string {
  return `R${(cents / 100).toFixed(2)}`;
}

/**
 * The natural next step to offer as the primary action, or null when the order
 * is finished or needs a judgement call rather than a default.
 *
 * A courier order goes out by courier and everything else is collected, so
 * `ready` has a sensible default per type rather than making the cashier pick
 * between two buttons that mean the same thing.
 */
export function suggestedNextStatus(order: OrderState): OrderStatus | null {
  // No status is the natural next step for a lay-buy: the next step is either
  // another instalment or collection, and neither is a status change.
  if (!usesStatusFlow(order.type)) return null;

  switch (order.status) {
    case "quoted":
      return "confirmed";
    case "confirmed":
      return order.type === "custom_manufacture" ? "in_production" : "ready";
    case "in_production":
      return "ready";
    case "ready":
      return order.type === "courier_delivery" ? "dispatched" : "collected";
    case "collected":
    case "dispatched":
      return "completed";
    default:
      return null;
  }
}

const STATUS_LABEL: Record<OrderStatus, string> = {
  quoted: "Quoted",
  confirmed: "Confirmed",
  in_production: "In production",
  ready: "Ready for collection",
  collected: "Collected",
  dispatched: "Dispatched",
  completed: "Completed",
  cancelled: "Cancelled",
};

export function orderStatusLabel(status: OrderStatus): string {
  return STATUS_LABEL[status] ?? status;
}

/** The verb for the button that performs a transition, e.g. "Mark ready". */
export function transitionLabel(next: OrderStatus): string {
  switch (next) {
    case "confirmed":
      return "Confirm order";
    case "in_production":
      return "Start production";
    case "ready":
      return "Mark ready";
    case "collected":
      return "Hand over to customer";
    case "dispatched":
      return "Mark dispatched";
    case "completed":
      return "Complete order";
    case "cancelled":
      return "Cancel order";
    default:
      return `Mark ${next}`;
  }
}
