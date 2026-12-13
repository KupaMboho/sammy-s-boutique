import { describe, expect, it } from "vitest";
import {
  type OrderState,
  type OrderStatus,
  allowedNextStatuses,
  canTransition,
  isTerminal,
  outstandingCents,
  suggestedNextStatus,
  usesStatusFlow,
} from "./orderLifecycle";

function order(overrides: Partial<OrderState> = {}): OrderState {
  return {
    status: "quoted",
    type: "custom_manufacture",
    quoteTotalCents: 100_000,
    depositPaidCents: 100_000,
    paymentTermsDays: null,
    ...overrides,
  };
}

describe("canTransition — the allowed graph", () => {
  it("moves a quote forward to confirmed", () => {
    expect(canTransition(order(), "confirmed").kind).toBe("ok");
  });

  it("refuses to skip from quoted straight to collected", () => {
    const result = canTransition(order(), "collected");
    expect(result.kind).toBe("blocked");
    if (result.kind !== "blocked") return;
    expect(result.reason).toContain("can't go from quoted to collected");
  });

  it("never moves out of a terminal status", () => {
    for (const status of ["completed", "cancelled"] as OrderStatus[]) {
      expect(isTerminal(status)).toBe(true);
      expect(canTransition(order({ status }), "ready").kind).toBe("blocked");
    }
  });

  it("allows cancelling right up until the goods leave, but not after", () => {
    for (const status of ["quoted", "confirmed", "in_production", "ready"] as OrderStatus[]) {
      expect(canTransition(order({ status }), "cancelled").kind).toBe("ok");
    }
    // Once it's gone, a return/refund is the correct instrument — cancelling
    // would erase the fact it ever went out.
    expect(canTransition(order({ status: "collected" }), "cancelled").kind).toBe("blocked");
    expect(canTransition(order({ status: "dispatched" }), "cancelled").kind).toBe("blocked");
  });

  it("lets a straightforward order skip production entirely", () => {
    expect(canTransition(order({ status: "confirmed" }), "ready").kind).toBe("ok");
  });

  it("routes both collected and dispatched to completed", () => {
    expect(canTransition(order({ status: "collected" }), "completed").kind).toBe("ok");
    expect(canTransition(order({ status: "dispatched" }), "completed").kind).toBe("ok");
  });
});

describe("canTransition — the money rule", () => {
  it("will not release goods against an unpaid balance", () => {
    const result = canTransition(
      order({ status: "ready", quoteTotalCents: 100_000, depositPaidCents: 40_000 }),
      "collected",
    );
    expect(result.kind).toBe("blocked");
    if (result.kind !== "blocked") return;
    expect(result.reason).toContain("R600.00");
  });

  it("releases goods once the balance is settled", () => {
    expect(
      canTransition(order({ status: "ready", depositPaidCents: 100_000 }), "collected").kind,
    ).toBe("ok");
  });

  it("lets an account customer take goods with a balance owing (OQ14: 30-day terms)", () => {
    const result = canTransition(
      order({
        status: "ready",
        type: "institution_bulk",
        quoteTotalCents: 100_000,
        depositPaidCents: 0,
        paymentTermsDays: 30,
      }),
      "collected",
    );
    expect(result.kind).toBe("ok");
  });

  it("applies the same rule to dispatch, not just collection", () => {
    expect(
      canTransition(
        order({ status: "ready", type: "courier_delivery", depositPaidCents: 0 }),
        "dispatched",
      ).kind,
    ).toBe("blocked");
  });

  it("does not block a non-releasing transition just because money is owing", () => {
    expect(
      canTransition(order({ status: "confirmed", depositPaidCents: 0 }), "in_production").kind,
    ).toBe("ok");
  });
});

describe("outstandingCents", () => {
  it("is what's left to pay", () => {
    expect(outstandingCents(order({ quoteTotalCents: 100_000, depositPaidCents: 30_000 }))).toBe(70_000);
  });

  it("never goes negative on an overpayment", () => {
    expect(outstandingCents(order({ quoteTotalCents: 100_000, depositPaidCents: 120_000 }))).toBe(0);
  });
});

describe("suggestedNextStatus", () => {
  it("sends a custom manufacture order into production", () => {
    expect(suggestedNextStatus(order({ status: "confirmed", type: "custom_manufacture" }))).toBe("in_production");
  });

  it("skips production for an order that isn't manufactured", () => {
    expect(suggestedNextStatus(order({ status: "confirmed", type: "courier_delivery" }))).toBe("ready");
  });

  it("dispatches a courier order but hands over everything else", () => {
    expect(suggestedNextStatus(order({ status: "ready", type: "courier_delivery" }))).toBe("dispatched");
    expect(suggestedNextStatus(order({ status: "ready", type: "institution_bulk" }))).toBe("collected");
  });

  it("offers nothing once the order is finished", () => {
    expect(suggestedNextStatus(order({ status: "completed" }))).toBeNull();
    expect(suggestedNextStatus(order({ status: "cancelled" }))).toBeNull();
  });
});

describe("allowedNextStatuses", () => {
  it("never offers a status that canTransition would reject on the graph", () => {
    const statuses: OrderStatus[] = [
      "quoted",
      "confirmed",
      "in_production",
      "ready",
      "collected",
      "dispatched",
      "completed",
      "cancelled",
    ];
    for (const status of statuses) {
      for (const next of allowedNextStatuses(status)) {
        // Paid in full, so only the graph is under test here.
        expect(canTransition(order({ status }), next).kind).toBe("ok");
      }
    }
  });
});

describe("a lay-buy is collected, not advanced", () => {
  const layBuy = (overrides: Partial<OrderState> = {}): OrderState => ({
    status: "confirmed",
    type: "lay_buy",
    quoteTotalCents: 125_000,
    depositPaidCents: 125_000,
    paymentTermsDays: null,
    ...overrides,
  });

  it("refuses the step that loses the gown and the money", () => {
    // The dangerous one: fully paid, so the money guard passes and the graph
    // allows ready -> collected. Taking it would hand over the gown with the
    // stock hold still in place, no sale raised, and no way back — the Collect
    // button is only offered while the order is not yet collected.
    const verdict = canTransition(layBuy({ status: "ready" }), "collected");
    expect(verdict.kind).toBe("blocked");
    expect(verdict.kind === "blocked" && verdict.reason).toContain("Collect at the till");
  });

  it("refuses every other status step too, paid or not", () => {
    for (const [status, next] of [
      ["confirmed", "in_production"],
      ["confirmed", "ready"],
      ["in_production", "ready"],
      ["ready", "dispatched"],
    ] as const) {
      expect(canTransition(layBuy({ status }), next).kind).toBe("blocked");
    }
  });

  it("still allows cancelling — a customer may change their mind", () => {
    expect(canTransition(layBuy(), "cancelled").kind).toBe("ok");
    expect(canTransition(layBuy({ status: "ready" }), "cancelled").kind).toBe("ok");
  });

  it("offers no suggested next step, so no screen shows a primary button", () => {
    expect(suggestedNextStatus(layBuy())).toBeNull();
    expect(suggestedNextStatus(layBuy({ status: "ready" }))).toBeNull();
  });

  it("leaves every other order type exactly as it was", () => {
    // The guard must not quietly change how ordinary orders behave.
    const custom: OrderState = {
      status: "ready",
      type: "custom_manufacture",
      quoteTotalCents: 50_000,
      depositPaidCents: 50_000,
      paymentTermsDays: null,
    };
    expect(canTransition(custom, "collected").kind).toBe("ok");
    expect(suggestedNextStatus({ ...custom, status: "confirmed" })).toBe("in_production");
    expect(usesStatusFlow("custom_manufacture")).toBe(true);
    expect(usesStatusFlow("courier_delivery")).toBe(true);
    expect(usesStatusFlow("institution_bulk")).toBe(true);
    expect(usesStatusFlow("lay_buy")).toBe(false);
  });
});
