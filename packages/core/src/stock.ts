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

/**
 * Lay-by reservations (ADR-016): `layby_reserve` (−qty) sets goods aside for a
 * customer and `layby_release` (+qty) gives them back to the shelf. They change
 * what is *available*, never what is *on hand*: the goods are still in Sammy's bag.
 */
export const RESERVATION_TYPES: readonly MovementType[] = ["layby_reserve", "layby_release"];

export function isReservation(type: MovementType): boolean {
  return type === "layby_reserve" || type === "layby_release";
}

/** Units physically held: every movement except lay-by reservations. */
export function stockOnHand(movements: readonly Pick<LedgerMovement, "qty" | "type">[]): number {
  return movements.reduce((sum, m) => (isReservation(m.type) ? sum : sum + m.qty), 0);
}

/** Units set aside on open lay-bys. */
export function stockReserved(movements: readonly Pick<LedgerMovement, "qty" | "type">[]): number {
  return movements.reduce((sum, m) => (isReservation(m.type) ? sum - m.qty : sum), 0);
}

/** On hand less lay-by reservations: what can still be sold. */
export function stockAvailable(movements: readonly Pick<LedgerMovement, "qty" | "type">[]): number {
  return stockOnHand(movements) - stockReserved(movements);
}

/** Types whose own unit cost feeds the average. */
const COSTED_INBOUND: ReadonlySet<MovementType> = new Set(["opening", "purchase"]);

/**
 * Perpetual weighted average cost in USD cents, or null when no movement has
 * ever given the product a cost.
 *
 * Tracks the stock's total value in whole cents alongside the units:
 * - costed inbound (opening, purchase): value += qty × its cost
 * - a voided purchase (purchase_void) takes its units back out at its own cost,
 *   undoing that receipt's pull on the average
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
    // Reservations don't move stock in or out, so they never touch the average.
    if (isReservation(m.type)) continue;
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
    if (m.qty < 0 && m.type === "purchase_void" && m.unitCostUsdCents !== null && units > 0) {
      const outUnits = Math.min(-m.qty, units);
      value = Math.max(value - outUnits * m.unitCostUsdCents, 0);
      units += m.qty;
      if (units > 0) average = divideRounded(value, units);
      else value = 0;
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

/** The level at or below which a product is "low": its own, else the shop default. */
export function lowStockLevel(reorderLevel: number | null, shopDefault: number): number {
  return reorderLevel ?? shopDefault;
}

export function isLowStock(onHand: number, level: number): boolean {
  return onHand <= level;
}

/**
 * Packs to order so stock ends above the reorder level: the smallest whole number
 * of packs that lifts on-hand past the level, and at least one. A floor, not a
 * forecast: Phase 3 sales velocity can refine it.
 */
export function suggestedPacks(onHand: number, level: number, packSize: number): number {
  if (!Number.isInteger(packSize) || packSize < 1) throw new RangeError("pack size must be 1+");
  const needed = level + 1 - onHand;
  return Math.max(1, Math.ceil(needed / packSize));
}

export const ADJUSTMENT_KINDS = ["adjust_count", "damaged", "expired", "personal_use"] as const;
export type AdjustmentKind = (typeof ADJUSTMENT_KINDS)[number];

export const ADJUSTMENT_LABELS: Record<AdjustmentKind, string> = {
  adjust_count: "Recount",
  damaged: "Damaged",
  expired: "Expired",
  personal_use: "Used myself",
};

/**
 * The signed movement for an adjustment. A recount gives the number she counted
 * and moves the difference (0 = nothing to record); the others take units out.
 */
export function adjustmentDelta(kind: AdjustmentKind, onHand: number, entered: number): number {
  if (!Number.isInteger(entered) || entered < 0) throw new RangeError("Enter a whole number");
  if (kind === "adjust_count") return entered - onHand;
  if (entered === 0) throw new RangeError("Enter how many");
  return -entered;
}
