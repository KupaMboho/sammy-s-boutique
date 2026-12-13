import { describe, expect, it } from "vitest";
import { checkCartAvailability, isLowStock, projectStockLevel, type StockLevel, type StockMovement } from "./stock";

const SYNCED: StockLevel = {
  variantId: "variant-1",
  qtyOnHand: 10,
  qtyOnHire: 2,
  qtyReserved: 1,
};

function movement(overrides: Partial<StockMovement> = {}): StockMovement {
  return { id: "m1", variantId: "variant-1", reason: "sold", qtyDelta: -1, ...overrides };
}

describe("projectStockLevel", () => {
  it("returns the synced level untouched when nothing is pending", () => {
    const level = projectStockLevel("variant-1", SYNCED, []);
    expect(level.qtyOnHand).toBe(10);
    expect(level.qtyAvailable).toBe(9);
    expect(level.pendingMovements).toBe(0);
  });

  it("starts from zero for a variant the device has never synced", () => {
    const level = projectStockLevel("variant-new", null, []);
    expect(level.qtyOnHand).toBe(0);
    expect(level.qtyAvailable).toBe(0);
  });

  it("replays an unsynced sale", () => {
    const level = projectStockLevel("variant-1", SYNCED, [movement({ qtyDelta: -2 })]);
    expect(level.qtyOnHand).toBe(8);
    expect(level.pendingMovements).toBe(1);
  });

  it("moves stock from on-hand to on-hire on hire_out", () => {
    const level = projectStockLevel("variant-1", SYNCED, [
      movement({ reason: "hire_out", qtyDelta: -3 }),
    ]);
    expect(level.qtyOnHand).toBe(7);
    expect(level.qtyOnHire).toBe(5);
  });

  it("moves stock back on hire_return", () => {
    const level = projectStockLevel("variant-1", SYNCED, [
      movement({ reason: "hire_return", qtyDelta: 2 }),
    ]);
    expect(level.qtyOnHand).toBe(12);
    expect(level.qtyOnHire).toBe(0);
  });

  it("reduces availability on a reservation hold without touching on-hand", () => {
    const level = projectStockLevel("variant-1", SYNCED, [
      movement({ reason: "reservation_hold", qtyDelta: -2 }),
    ]);
    expect(level.qtyOnHand).toBe(10);
    expect(level.qtyReserved).toBe(3);
    expect(level.qtyAvailable).toBe(7);
  });

  it("releases a reservation hold", () => {
    const level = projectStockLevel("variant-1", SYNCED, [
      movement({ reason: "reservation_release", qtyDelta: 1 }),
    ]);
    expect(level.qtyReserved).toBe(0);
    expect(level.qtyAvailable).toBe(10);
  });

  it("ignores movements belonging to other variants", () => {
    const level = projectStockLevel("variant-1", SYNCED, [
      movement({ variantId: "variant-2", qtyDelta: -5 }),
    ]);
    expect(level.qtyOnHand).toBe(10);
    expect(level.pendingMovements).toBe(0);
  });

  it("allows a negative projection — offline oversell is accepted, not blocked", () => {
    const level = projectStockLevel("variant-1", { ...SYNCED, qtyOnHand: 1, qtyReserved: 0 }, [
      movement({ qtyDelta: -1 }),
      movement({ id: "m2", qtyDelta: -1 }),
    ]);
    expect(level.qtyOnHand).toBe(-1);
    expect(level.qtyAvailable).toBe(-1);
  });

  it("replays a batch in order and matches the DB sign convention", () => {
    const level = projectStockLevel("variant-1", SYNCED, [
      movement({ id: "m1", reason: "received", qtyDelta: 5 }),
      movement({ id: "m2", reason: "sold", qtyDelta: -3 }),
      movement({ id: "m3", reason: "hire_out", qtyDelta: -2 }),
      movement({ id: "m4", reason: "write_off", qtyDelta: -1 }),
    ]);
    expect(level.qtyOnHand).toBe(9);
    expect(level.qtyOnHire).toBe(4);
    expect(level.pendingMovements).toBe(4);
  });
});

describe("isLowStock", () => {
  it("flags at or below the reorder point", () => {
    const level = projectStockLevel("variant-1", { ...SYNCED, qtyOnHand: 3, qtyReserved: 0 }, []);
    expect(isLowStock(level, 3)).toBe(true);
    expect(isLowStock(level, 2)).toBe(false);
  });
});

describe("checkCartAvailability", () => {
  it("is silent when everything requested is on the shelf", () => {
    const warnings = checkCartAvailability(
      [{ variantId: "v1", description: "Gown L", qty: 2 }],
      new Map([["v1", 5]]),
    );
    expect(warnings).toEqual([]);
  });

  it("warns when a line asks for more than is available", () => {
    const warnings = checkCartAvailability(
      [{ variantId: "v1", description: "Gown L", qty: 3 }],
      new Map([["v1", 2]]),
    );
    expect(warnings).toEqual([{ variantId: "v1", description: "Gown L", requestedQty: 3, availableQty: 2 }]);
  });

  it("sums the same variant across separate cart lines before comparing", () => {
    // A sale line and a hire line for one variant both draw on the same shelf.
    const warnings = checkCartAvailability(
      [
        { variantId: "v1", description: "Gown L", qty: 2 },
        { variantId: "v1", description: "Gown L — Hire", qty: 2 },
      ],
      new Map([["v1", 3]]),
    );
    expect(warnings).toHaveLength(1);
    expect(warnings[0]?.requestedQty).toBe(4);
  });

  it("treats a variant with no stock row at all as zero available", () => {
    const warnings = checkCartAvailability([{ variantId: "unknown", description: "New", qty: 1 }], new Map());
    expect(warnings[0]?.availableQty).toBe(0);
  });

  it("does not warn at exactly the available quantity", () => {
    expect(checkCartAvailability([{ variantId: "v1", description: "G", qty: 2 }], new Map([["v1", 2]]))).toEqual([]);
  });
});
