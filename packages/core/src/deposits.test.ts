import { describe, expect, it } from "vitest";
import { type DamageFeeTier, type HirePolicy, calculateDamageFee, calculateLateFee, daysLate } from "./fees";
import {
  type HireLineState,
  type HireLineSyncedState,
  type ReturnedLineInput,
  type UnsyncedReturnEvent,
  projectHireLineOutstanding,
  settleHireReturn,
} from "./deposits";

/** OQ11: R100.00 per item per day overdue. Effective-dated, never hardcoded in app code. */
const POLICY: HirePolicy = {
  id: "policy-1",
  effectiveFrom: new Date("2026-01-01T00:00:00Z"),
  hirePeriodDays: 3,
  gracePeriodDays: 0,
  lateFeeCentsPerDay: 10_000,
  defaultDepositCents: 25_000,
};

const DAMAGE_TIERS: readonly DamageFeeTier[] = [
  {
    id: "tier-damaged-full",
    label: "Damaged — full deposit",
    condition: "damaged",
    basis: "pct_of_deposit",
    amountCents: null,
    percentBp: 10_000,
  },
  {
    id: "tier-lost-replacement",
    label: "Lost — replacement value",
    condition: "lost",
    basis: "pct_of_replacement",
    amountCents: null,
    percentBp: 10_000,
  },
];

function line(overrides: Partial<HireLineState> = {}): HireLineState {
  return {
    id: "line-1",
    variantId: "variant-1",
    qtyOut: 2,
    qtyReturned: 0,
    qtyLost: 0,
    qtyDamaged: 0,
    depositCentsPerUnit: 25_000,
    replacementValueCents: 120_000,
    dueDate: new Date("2026-03-10T00:00:00Z"),
    ...overrides,
  };
}

function returned(overrides: Partial<ReturnedLineInput> = {}): ReturnedLineInput {
  return {
    hireLineId: "line-1",
    qtyOk: 0,
    qtyDamaged: 0,
    qtyLost: 0,
    damageTierId: null,
    lossTierId: null,
    ...overrides,
  };
}

describe("daysLate", () => {
  it("is zero when returned on the due date, whatever the time of day", () => {
    expect(daysLate(new Date("2026-03-10T00:00:00Z"), new Date("2026-03-10T18:30:00Z"), 0)).toBe(0);
  });

  it("counts whole days past the due date", () => {
    expect(daysLate(new Date("2026-03-10T00:00:00Z"), new Date("2026-03-13T09:00:00Z"), 0)).toBe(3);
  });

  it("never goes negative for an early return", () => {
    expect(daysLate(new Date("2026-03-10T00:00:00Z"), new Date("2026-03-08T09:00:00Z"), 0)).toBe(0);
  });

  it("subtracts the grace period", () => {
    expect(daysLate(new Date("2026-03-10T00:00:00Z"), new Date("2026-03-13T09:00:00Z"), 2)).toBe(1);
  });
});

describe("calculateLateFee", () => {
  it("charges R100 per item per day", () => {
    expect(calculateLateFee(POLICY, new Date("2026-03-10T00:00:00Z"), new Date("2026-03-12T00:00:00Z"), 2)).toBe(
      40_000,
    );
  });

  it("charges nothing for an on-time return", () => {
    expect(calculateLateFee(POLICY, new Date("2026-03-10T00:00:00Z"), new Date("2026-03-10T00:00:00Z"), 2)).toBe(0);
  });
});

describe("calculateDamageFee", () => {
  it("reports unconfigured rather than guessing when no tiers exist (OQ10)", () => {
    const result = calculateDamageFee([], "damaged", null, 25_000, 120_000);
    expect(result.kind).toBe("unconfigured");
  });

  it("reports unconfigured when tiers exist but none was selected", () => {
    const result = calculateDamageFee(DAMAGE_TIERS, "damaged", null, 25_000, 120_000);
    expect(result.kind).toBe("unconfigured");
  });

  it("reports unconfigured when a replacement-based tier hits an item with no replacement value", () => {
    const result = calculateDamageFee(DAMAGE_TIERS, "lost", "tier-lost-replacement", 25_000, null);
    expect(result.kind).toBe("unconfigured");
  });

  it("computes a percentage of the deposit", () => {
    expect(calculateDamageFee(DAMAGE_TIERS, "damaged", "tier-damaged-full", 25_000, 120_000)).toEqual({
      kind: "ok",
      amountCents: 25_000,
    });
  });
});

describe("settleHireReturn", () => {
  it("refunds the whole pool on a clean, on-time return", () => {
    const result = settleHireReturn(
      [line()],
      [returned({ qtyOk: 2 })],
      POLICY,
      DAMAGE_TIERS,
      new Date("2026-03-10T10:00:00Z"),
      25_000, // one flat deposit, regardless of the 2 units on this line
    );

    expect(result.kind).toBe("ok");
    if (result.kind !== "ok") return;
    expect(result.totalRefundCents).toBe(25_000);
    expect(result.totalOwedCents).toBe(0);
    expect(result.ledgerEntries).toEqual([
      { event: "refunded", amountCents: 25_000, hireLineId: null },
    ]);
  });

  it("handles a partial return — cap back, gown still out", () => {
    const result = settleHireReturn(
      [line({ qtyOut: 2 })],
      [returned({ qtyOk: 1 })],
      POLICY,
      DAMAGE_TIERS,
      new Date("2026-03-10T10:00:00Z"),
      25_000,
    );

    expect(result.kind).toBe("ok");
    if (result.kind !== "ok") return;
    expect(result.lines[0]?.qtySettled).toBe(1);
    expect(result.totalRefundCents).toBe(25_000);
  });

  it("applies the pool to a late fee and refunds the remainder", () => {
    // 1 item, 2 days late = R200 fee against a R250 pool -> R50 back.
    const result = settleHireReturn(
      [line({ qtyOut: 1 })],
      [returned({ qtyOk: 1 })],
      POLICY,
      DAMAGE_TIERS,
      new Date("2026-03-12T10:00:00Z"),
      25_000,
    );

    expect(result.kind).toBe("ok");
    if (result.kind !== "ok") return;
    expect(result.lines[0]?.lateFeeCents).toBe(20_000);
    expect(result.depositAppliedCents).toBe(20_000);
    expect(result.totalRefundCents).toBe(5_000);
    expect(result.totalOwedCents).toBe(0);
  });

  it("leaves the customer owing when fees exceed the pool", () => {
    // 1 item, 5 days late = R500 fee against a R250 pool -> R250 still owed.
    const result = settleHireReturn(
      [line({ qtyOut: 1 })],
      [returned({ qtyOk: 1 })],
      POLICY,
      DAMAGE_TIERS,
      new Date("2026-03-15T10:00:00Z"),
      25_000,
    );

    expect(result.kind).toBe("ok");
    if (result.kind !== "ok") return;
    expect(result.totalRefundCents).toBe(0);
    expect(result.totalOwedCents).toBe(25_000);
  });

  it("applies the pool to the replacement charge on a lost item", () => {
    const result = settleHireReturn(
      [line({ qtyOut: 1 })],
      [returned({ qtyLost: 1, lossTierId: "tier-lost-replacement" })],
      POLICY,
      DAMAGE_TIERS,
      new Date("2026-03-10T10:00:00Z"),
      25_000,
    );

    expect(result.kind).toBe("ok");
    if (result.kind !== "ok") return;
    // R1200 replacement charge, R250 pool applied against it, R950 still owed.
    expect(result.lines[0]?.lossFeeCents).toBe(120_000);
    expect(result.depositAppliedCents).toBe(25_000);
    expect(result.totalRefundCents).toBe(0);
    expect(result.totalOwedCents).toBe(95_000);
    // Never auto-forfeited: a fee was raised, so this is applied_to_fee, not income.
    expect(result.ledgerEntries.some((entry) => entry.event === "forfeited")).toBe(false);
  });

  it("a big loss fee on one line can consume the whole pool, leaving nothing for a clean line in the same visit", () => {
    // One flat R250 deposit for the whole agreement — not R250 per gown. The
    // R1200 loss fee eats the entire pool; the clean gown's own line has no
    // separate deposit left to release, matching "one pool per agreement."
    const result = settleHireReturn(
      [line({ id: "line-1", qtyOut: 1 }), line({ id: "line-2", variantId: "variant-2", qtyOut: 1 })],
      [returned({ hireLineId: "line-1", qtyOk: 1 }), returned({ hireLineId: "line-2", qtyLost: 1, lossTierId: "tier-lost-replacement" })],
      POLICY,
      DAMAGE_TIERS,
      new Date("2026-03-10T10:00:00Z"),
      25_000,
    );

    expect(result.kind).toBe("ok");
    if (result.kind !== "ok") return;
    expect(result.totalFeesCents).toBe(120_000);
    expect(result.depositAppliedCents).toBe(25_000);
    expect(result.totalRefundCents).toBe(0);
    expect(result.totalOwedCents).toBe(95_000);
  });

  it("refuses an over-return rather than settling more than went out", () => {
    const result = settleHireReturn(
      [line({ qtyOut: 2, qtyReturned: 1 })],
      [returned({ qtyOk: 2 })],
      POLICY,
      DAMAGE_TIERS,
      new Date("2026-03-10T10:00:00Z"),
      25_000,
    );

    expect(result.kind).toBe("invalid");
    if (result.kind !== "invalid") return;
    expect(result.errors[0]).toContain("only 1 of 2 remain outstanding");
  });

  it("blocks settlement as unconfigured when a damaged item has no tier set (OQ10)", () => {
    const result = settleHireReturn(
      [line({ qtyOut: 1 })],
      [returned({ qtyDamaged: 1 })],
      POLICY,
      [],
      new Date("2026-03-10T10:00:00Z"),
      25_000,
    );

    expect(result.kind).toBe("unconfigured");
    if (result.kind !== "unconfigured") return;
    expect(result.reasons[0]).toContain("No damaged fee tier is configured");
  });

  it("keeps refund and fee-application as separate ledger events, never a single net figure", () => {
    const result = settleHireReturn(
      [line({ qtyOut: 1 })],
      [returned({ qtyOk: 1 })],
      POLICY,
      DAMAGE_TIERS,
      new Date("2026-03-12T10:00:00Z"),
      25_000,
    );

    expect(result.kind).toBe("ok");
    if (result.kind !== "ok") return;
    const events = result.ledgerEntries.map((entry) => entry.event).sort();
    expect(events).toEqual(["applied_to_fee", "refunded"]);
  });

  it("rejects a return against a line that is not on the agreement", () => {
    const result = settleHireReturn(
      [line()],
      [returned({ hireLineId: "line-not-here", qtyOk: 1 })],
      POLICY,
      DAMAGE_TIERS,
      new Date("2026-03-10T10:00:00Z"),
      25_000,
    );
    expect(result.kind).toBe("invalid");
  });
});

describe("projectHireLineOutstanding", () => {
  function synced(overrides: Partial<HireLineSyncedState> = {}): HireLineSyncedState {
    return { id: "line-1", qtyOut: 2, qtyReturned: 0, qtyLost: 0, qtyDamaged: 0, ...overrides };
  }

  it("reports fully outstanding with no synced or unsynced activity", () => {
    const result = projectHireLineOutstanding(synced(), []);
    expect(result.qtyOutstanding).toBe(2);
  });

  it("subtracts a synced return", () => {
    const result = projectHireLineOutstanding(synced({ qtyReturned: 1 }), []);
    expect(result.qtyOutstanding).toBe(1);
  });

  it("replays an unsynced return event not yet reflected in the synced row", () => {
    const events: readonly UnsyncedReturnEvent[] = [{ hireLineId: "line-1", qty: 1, condition: "ok" }];
    const result = projectHireLineOutstanding(synced(), events);
    expect(result.qtyReturned).toBe(1);
    expect(result.qtyOutstanding).toBe(1);
  });

  it("combines synced and unsynced activity across two offline partial returns on the same line", () => {
    // First return (already synced): 1 ok. Second return (still local-only): 1 lost.
    const events: readonly UnsyncedReturnEvent[] = [{ hireLineId: "line-1", qty: 1, condition: "lost" }];
    const result = projectHireLineOutstanding(synced({ qtyOut: 2, qtyReturned: 1 }), events);
    expect(result.qtyReturned).toBe(1);
    expect(result.qtyLost).toBe(1);
    expect(result.qtyOutstanding).toBe(0);
  });

  it("ignores unsynced events for a different hire line", () => {
    const events: readonly UnsyncedReturnEvent[] = [{ hireLineId: "some-other-line", qty: 1, condition: "ok" }];
    const result = projectHireLineOutstanding(synced(), events);
    expect(result.qtyOutstanding).toBe(2);
  });

  it("splits damaged and lost quantities independently", () => {
    const events: readonly UnsyncedReturnEvent[] = [
      { hireLineId: "line-1", qty: 1, condition: "damaged" },
      { hireLineId: "line-1", qty: 1, condition: "lost" },
    ];
    const result = projectHireLineOutstanding(synced({ qtyOut: 3 }), events);
    expect(result.qtyDamaged).toBe(1);
    expect(result.qtyLost).toBe(1);
    expect(result.qtyOutstanding).toBe(1);
  });
});
