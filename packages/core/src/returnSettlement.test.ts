import { describe, expect, it } from "vitest";
import type { DamageFeeTier, HirePolicy } from "./fees";
import type { HireLineState, ReturnedLineInput } from "./deposits";
import { buildReturnSettlement } from "./returnSettlement";

/** OQ11: R100.00 per item per day overdue. Same fixture shape as deposits.test.ts. */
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

describe("buildReturnSettlement", () => {
  it("a clean, on-time return produces only a refund transaction — no fee transaction at all", () => {
    const plan = buildReturnSettlement(
      [line()],
      [returned({ qtyOk: 2 })],
      POLICY,
      DAMAGE_TIERS,
      new Date("2026-03-10T10:00:00Z"),
      25_000, // one flat deposit pool for the agreement, regardless of the 2 units
    );

    expect(plan.kind).toBe("ok");
    if (plan.kind !== "ok") return;
    expect(plan.feeTransaction).toBeNull();
    expect(plan.refundTransaction).toEqual({ amountCents: 25_000 });
    expect(plan.lineEvents).toEqual([
      { hireLineId: "line-1", qty: 2, condition: "ok", daysLate: 0, lateFeeCents: 0, damageFeeTierId: null, damageFeeCents: 0 },
    ]);
  });

  it("an exact wash (fees exactly consume the pool) still records the fee as revenue, settled entirely by deposit_applied, with nothing left to refund", () => {
    // 1 item, 2 days late = R200 fee against a R200 pool -> R0 owed, R0 refunded.
    const plan = buildReturnSettlement(
      [line({ qtyOut: 1 })],
      [returned({ qtyOk: 1 })],
      POLICY,
      DAMAGE_TIERS,
      new Date("2026-03-12T10:00:00Z"),
      20_000,
    );

    expect(plan.kind).toBe("ok");
    if (plan.kind !== "ok") return;
    expect(plan.feeTransaction).toEqual({
      totalCents: 20_000,
      lines: [{ feeKind: "late", amountCents: 20_000 }],
      depositAppliedCents: 20_000,
      balanceOwedCents: 0,
    });
    expect(plan.refundTransaction).toBeNull();
  });

  it("truly nothing charged and nothing to refund (zero pool remaining, on-time) produces neither transaction", () => {
    const plan = buildReturnSettlement(
      [line({ qtyOut: 1 })],
      [returned({ qtyOk: 1 })],
      POLICY,
      DAMAGE_TIERS,
      new Date("2026-03-10T10:00:00Z"),
      0, // e.g. a prior return on this agreement already spent the whole pool
    );

    expect(plan.kind).toBe("ok");
    if (plan.kind !== "ok") return;
    expect(plan.feeTransaction).toBeNull();
    expect(plan.refundTransaction).toBeNull();
  });

  it("fees exceeding the pool produce a fee transaction whose payments reconcile via deposit_applied + balance owed", () => {
    // 1 item, 5 days late = R500 fee against a R250 pool -> R250 still owed.
    const plan = buildReturnSettlement(
      [line({ qtyOut: 1 })],
      [returned({ qtyOk: 1 })],
      POLICY,
      DAMAGE_TIERS,
      new Date("2026-03-15T10:00:00Z"),
      25_000,
    );

    expect(plan.kind).toBe("ok");
    if (plan.kind !== "ok") return;
    expect(plan.feeTransaction).toEqual({
      totalCents: 50_000,
      lines: [{ feeKind: "late", amountCents: 50_000 }],
      depositAppliedCents: 25_000,
      balanceOwedCents: 25_000,
    });
    // The two payments (deposit_applied + real money) must sum to exactly totalCents.
    if (!plan.feeTransaction) throw new Error("expected a fee transaction");
    expect(plan.feeTransaction.depositAppliedCents + plan.feeTransaction.balanceOwedCents).toBe(
      plan.feeTransaction.totalCents,
    );
    expect(plan.refundTransaction).toBeNull();
  });

  it("a big loss fee on one line consumes the whole agreement's pool, leaving nothing to refund a clean line in the same visit", () => {
    // One flat R250 deposit for the whole agreement, not R250 per gown (ADR-011,
    // superseding OQ23's original per-item/pooled-sum framing). The R1200 loss
    // fee eats the entire pool; the clean gown has nothing separate to release.
    const plan = buildReturnSettlement(
      [line({ id: "line-1", qtyOut: 1 }), line({ id: "line-2", variantId: "variant-2", qtyOut: 1 })],
      [returned({ hireLineId: "line-1", qtyOk: 1 }), returned({ hireLineId: "line-2", qtyLost: 1, lossTierId: "tier-lost-replacement" })],
      POLICY,
      DAMAGE_TIERS,
      new Date("2026-03-10T10:00:00Z"),
      25_000,
    );

    expect(plan.kind).toBe("ok");
    if (plan.kind !== "ok") return;
    expect(plan.refundTransaction).toBeNull();
    expect(plan.feeTransaction).toEqual({
      totalCents: 120_000,
      lines: [{ feeKind: "loss", amountCents: 120_000 }],
      depositAppliedCents: 25_000,
      balanceOwedCents: 95_000,
    });
  });

  it("separates late fees from damage fees into distinct fee lines", () => {
    const plan = buildReturnSettlement(
      [line({ qtyOut: 1 })],
      [returned({ qtyDamaged: 1, damageTierId: "tier-damaged-full" })],
      POLICY,
      DAMAGE_TIERS,
      new Date("2026-03-12T10:00:00Z"), // 2 days late
      100_000,
    );

    expect(plan.kind).toBe("ok");
    if (plan.kind !== "ok") return;
    const kinds = plan.feeTransaction?.lines.map((l) => l.feeKind).sort();
    expect(kinds).toEqual(["damage", "late"]);
  });

  it("writes one hire_return_line_events row per non-zero condition group on a mixed-condition line", () => {
    const plan = buildReturnSettlement(
      [line({ qtyOut: 3 })],
      [returned({ qtyOk: 1, qtyDamaged: 1, qtyLost: 1, damageTierId: "tier-damaged-full", lossTierId: "tier-lost-replacement" })],
      POLICY,
      DAMAGE_TIERS,
      new Date("2026-03-10T10:00:00Z"),
      25_000,
    );

    expect(plan.kind).toBe("ok");
    if (plan.kind !== "ok") return;
    expect(plan.lineEvents).toHaveLength(3);
    expect(plan.lineEvents.map((e) => e.condition).sort()).toEqual(["damaged", "lost", "ok"]);
  });

  it("stays unconfigured (not a guessed fee) when a damaged item has no tier set (OQ10)", () => {
    const plan = buildReturnSettlement(
      [line({ qtyOut: 1 })],
      [returned({ qtyDamaged: 1 })],
      POLICY,
      [],
      new Date("2026-03-10T10:00:00Z"),
      25_000,
    );
    expect(plan.kind).toBe("unconfigured");
  });

  it("passes through invalid (over-return) without attempting to build any rows", () => {
    const plan = buildReturnSettlement(
      [line({ qtyOut: 1, qtyReturned: 1 })],
      [returned({ qtyOk: 1 })],
      POLICY,
      DAMAGE_TIERS,
      new Date("2026-03-10T10:00:00Z"),
      25_000,
    );
    expect(plan.kind).toBe("invalid");
  });

  it("passes through the pooled, agreement-level deposit ledger entries from settleHireReturn", () => {
    const plan = buildReturnSettlement(
      [line()],
      [returned({ qtyOk: 2 })],
      POLICY,
      DAMAGE_TIERS,
      new Date("2026-03-10T10:00:00Z"),
      25_000,
    );
    expect(plan.kind).toBe("ok");
    if (plan.kind !== "ok") return;
    expect(plan.ledgerEntries).toEqual([{ event: "refunded", amountCents: 25_000, hireLineId: null }]);
  });
});
