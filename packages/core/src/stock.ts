/**
 * On-device stock projection.
 *
 * The tablet shows a level by replaying its own unsynced movements over the last
 * known synced level (BRIEF §5.2). It never stores a computed quantity — this is a
 * pure projection, recomputed on read, so a movement that later syncs and comes back
 * from the server cannot be double-counted.
 */

export type StockReason =
  | "received"
  | "sold"
  | "sale_return"
  | "hire_out"
  | "hire_return"
  | "cleaning_in"
  | "cleaning_out"
  | "adjustment"
  | "write_off"
  | "stocktake"
  | "reservation_hold"
  | "reservation_release"
  | "void_reversal";

export interface StockMovement {
  readonly id: string;
  readonly variantId: string;
  readonly reason: StockReason;
  /** Signed effect on availability. Mirrors the DB sign convention exactly. */
  readonly qtyDelta: number;
}

export interface StockLevel {
  readonly variantId: string;
  readonly qtyOnHand: number;
  readonly qtyOnHire: number;
  readonly qtyReserved: number;
}

export interface ProjectedLevel extends StockLevel {
  readonly qtyAvailable: number;
  /** How many unsynced local movements contributed. Drives the "pending" hint at the counter. */
  readonly pendingMovements: number;
}

const EMPTY: StockLevel = { variantId: "", qtyOnHand: 0, qtyOnHire: 0, qtyReserved: 0 };

/**
 * Projects the current level for one variant.
 *
 * Deliberately allows a negative result: offline oversell is accepted, not prevented
 * (BRIEF §5.2). Two devices selling the last gown must both commit; the conflict
 * surfaces on the Exceptions report, and the counter shows a soft "verify on shelf"
 * hint rather than a hard block that would lose a sale.
 */
export function projectStockLevel(
  variantId: string,
  syncedLevel: StockLevel | null,
  unsyncedMovements: readonly StockMovement[],
): ProjectedLevel {
  const base = syncedLevel ?? { ...EMPTY, variantId };
  let onHand = base.qtyOnHand;
  let onHire = base.qtyOnHire;
  let reserved = base.qtyReserved;
  let pending = 0;

  for (const movement of unsyncedMovements) {
    if (movement.variantId !== variantId) continue;
    pending += 1;

    switch (movement.reason) {
      case "hire_out":
      case "hire_return":
        onHand += movement.qtyDelta;
        onHire -= movement.qtyDelta;
        break;
      case "reservation_hold":
      case "reservation_release":
        reserved -= movement.qtyDelta;
        break;
      default:
        onHand += movement.qtyDelta;
        break;
    }
  }

  return {
    variantId,
    qtyOnHand: onHand,
    qtyOnHire: onHire,
    qtyReserved: reserved,
    qtyAvailable: onHand - reserved,
    pendingMovements: pending,
  };
}

/** Soft low-stock hint for the sell screen. Never blocks adding to the cart. */
export function isLowStock(level: ProjectedLevel, reorderPoint: number): boolean {
  return level.qtyAvailable <= reorderPoint;
}

export interface CartAvailabilityLine {
  readonly variantId: string;
  readonly description: string;
  readonly qty: number;
}

export interface AvailabilityWarning {
  readonly variantId: string;
  readonly description: string;
  readonly requestedQty: number;
  readonly availableQty: number;
}

/**
 * Flags cart lines that ask for more than the shelf is believed to hold.
 *
 * Deliberately a *warning*, not a veto. BRIEF §5.2 accepts oversell at the
 * counter rather than blocking it, and the reason still holds: this device's
 * stock figure is only as fresh as its last sync, so a hard block would refuse
 * real money over a number that may simply be stale. The cashier can see the
 * shelf; the app cannot. Surfacing "you're selling 3, we think there are 2"
 * lets them check and carry on, and the discrepancy lands on the Exceptions
 * report either way.
 *
 * If the shop ever decides a hard block is wanted, this is the single place the
 * policy lives — the caller decides what to do with the warnings.
 */
export function checkCartAvailability(
  lines: readonly CartAvailabilityLine[],
  availableByVariant: ReadonlyMap<string, number>,
): readonly AvailabilityWarning[] {
  const requested = new Map<string, { description: string; qty: number }>();
  for (const line of lines) {
    const existing = requested.get(line.variantId);
    requested.set(line.variantId, {
      description: existing?.description ?? line.description,
      qty: (existing?.qty ?? 0) + line.qty,
    });
  }

  const warnings: AvailabilityWarning[] = [];
  for (const [variantId, { description, qty }] of requested) {
    const availableQty = availableByVariant.get(variantId) ?? 0;
    if (qty > availableQty) {
      warnings.push({ variantId, description, requestedQty: qty, availableQty });
    }
  }
  return warnings;
}
