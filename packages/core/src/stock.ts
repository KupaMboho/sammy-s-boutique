/**
 * The stock ledger (rule 4): stock on hand is the sum of `stock_movements`, and
 * weighted average cost is derived from the same rows (ADR-011). Nothing here
 * stores a quantity.
 */

import { type Cents, divideRounded } from "./money";

export const MOVEMENT_TYPES = [
  "opening",
  "purchase",
  "sale",
  "refund",
  "void",
  "adjust_count",
  "damaged",
  "expired",
  "personal_use",
  "layby_reserve",
  "layby_release",
  "purchase_void",
] as const;
export type MovementType = (typeof MOVEMENT_TYPES)[number];

export interface LedgerMovement {
  readonly id: string;
  readonly occurredAt: string;
  /** Signed: + in, − out. Never zero. */
  readonly qty: number;
  readonly type: MovementType;
  /** Set on inbound stock that brings its own cost (opening, purchase). */
  readonly unitCostUsdCents: Cents | null;
}

export function stockOnHand(movements: readonly Pick<LedgerMovement, "qty">[]): number {
  return movements.reduce((sum, m) => sum + m.qty, 0);
}

/** Types whose own unit cost feeds the average. */
const COSTED_INBOUND: ReadonlySet<MovementType> = new Set(["opening", "purchase"]);

/**
 * Perpetual weighted average cost in USD cents, or null when no movement has
 * ever given the product a cost.
 *
 * Tracks the stock's total value in whole cents alongside the units:
 * - costed inbound (opening, purchase): value += qty × its cost
 * - anything else in or out (sales, refunds, voids, adjustments): moves at the
 *   current average, so it never changes the average
 * When stock has run to zero or below (offline oversell, ADR-007), the next
 * costed receipt resets the average to its own cost: there is nothing left to
 * average against.
 *
 * Order: `occurredAt`, then id, so the phone and the tablet compute the same
 * answer from the same rows whatever order sync delivered them in.
 */
export function averageCost(movements: readonly LedgerMovement[]): Cents | null {
  const ordered = [...movements].sort((a, b) =>
    a.occurredAt === b.occurredAt
      ? a.id < b.id
        ? -1
        : a.id > b.id
          ? 1
          : 0
      : a.occurredAt < b.occurredAt
        ? -1
        : 1,
  );

  let units = 0;
  let value = 0;
  let average: Cents | null = null;

  for (const m of ordered) {
    if (m.qty > 0 && COSTED_INBOUND.has(m.type) && m.unitCostUsdCents !== null) {
      if (units <= 0) {
        units += m.qty;
        value = units > 0 ? units * m.unitCostUsdCents : 0;
        average = m.unitCostUsdCents;
      } else {
        units += m.qty;
        value += m.qty * m.unitCostUsdCents;
        average = divideRounded(value, units);
      }
      continue;
    }
    // Uncosted movement: moves at the current average.
    if (units > 0 && m.qty < 0) {
      const outUnits = Math.min(-m.qty, units);
      value -= outUnits === units ? value : divideRounded(value * outUnits, units);
    } else if (m.qty > 0 && average !== null) {
      value += (units < 0 ? Math.max(units + m.qty, 0) : m.qty) * average;
    }
    units += m.qty;
    if (units <= 0) value = 0;
  }
  return average;
}

/** "Negative stock, recount" (ADR-007): sold more than the ledger knew about. */
export function isNegativeStock(onHand: number): boolean {
  return onHand < 0;
}
