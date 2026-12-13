import { describe, expect, it } from "vitest";
import { MIN_DELIVERY_FEE_CENTS, type OrderSyncedState, type UnsyncedAccountPayment, projectOrderDepositPaid } from "./orders";

describe("MIN_DELIVERY_FEE_CENTS", () => {
  it("is R110.00, OQ13's floor", () => {
    expect(MIN_DELIVERY_FEE_CENTS).toBe(11_000);
  });
});

describe("projectOrderDepositPaid", () => {
  function synced(overrides: Partial<OrderSyncedState> = {}): OrderSyncedState {
    return { id: "order-1", quoteTotalCents: 100_000, depositPaidCents: 0, ...overrides };
  }

  it("reports the full balance due with no payments at all", () => {
    const result = projectOrderDepositPaid(synced(), []);
    expect(result.depositPaidCents).toBe(0);
    expect(result.balanceDueCents).toBe(100_000);
  });

  it("subtracts a synced deposit already reflected on the row", () => {
    const result = projectOrderDepositPaid(synced({ depositPaidCents: 30_000 }), []);
    expect(result.balanceDueCents).toBe(70_000);
  });

  it("replays an unsynced payment not yet reflected in the synced row", () => {
    const payments: readonly UnsyncedAccountPayment[] = [{ orderId: "order-1", amountCents: 30_000 }];
    const result = projectOrderDepositPaid(synced(), payments);
    expect(result.depositPaidCents).toBe(30_000);
    expect(result.balanceDueCents).toBe(70_000);
  });

  it("combines a synced deposit and an unsynced later payment", () => {
    const payments: readonly UnsyncedAccountPayment[] = [{ orderId: "order-1", amountCents: 20_000 }];
    const result = projectOrderDepositPaid(synced({ depositPaidCents: 30_000 }), payments);
    expect(result.depositPaidCents).toBe(50_000);
    expect(result.balanceDueCents).toBe(50_000);
  });

  it("ignores unsynced payments for a different order", () => {
    const payments: readonly UnsyncedAccountPayment[] = [{ orderId: "some-other-order", amountCents: 50_000 }];
    const result = projectOrderDepositPaid(synced(), payments);
    expect(result.depositPaidCents).toBe(0);
    expect(result.balanceDueCents).toBe(100_000);
  });

  it("allows a zero balance once fully paid", () => {
    const payments: readonly UnsyncedAccountPayment[] = [{ orderId: "order-1", amountCents: 100_000 }];
    const result = projectOrderDepositPaid(synced(), payments);
    expect(result.balanceDueCents).toBe(0);
  });
});
