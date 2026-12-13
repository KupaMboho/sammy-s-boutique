import { describe, expect, it } from "vitest";
import { DECEMBER, month } from "../test/fixtures/month";
import {
  AccountError,
  accountBalance,
  allocatePayment,
  balanceMessage,
  canCompleteLayby,
  isOverdue,
  planLaybyCancel,
  planPartPayment,
  refundPayout,
} from "./accounts";
import { buildReport, outstandingBalances } from "./reports";
import {
  type LedgerMovement,
  averageCost,
  stockAvailable,
  stockOnHand,
  stockReserved,
} from "./stock";

describe("accountBalance", () => {
  it("is total − refunds − payments", () => {
    expect(accountBalance({ totalCents: 2000, refundedCents: 0, paidCents: 500 })).toBe(1500);
    // credit sale, return of $3.00 taken off what's owed
    expect(accountBalance({ totalCents: 1000, refundedCents: 300, paidCents: 0 })).toBe(700);
    // paid sale refunded $3.00 and paid out: payments net 7.00
    expect(accountBalance({ totalCents: 1000, refundedCents: 300, paidCents: 700 })).toBe(0);
  });
});

describe("planPartPayment (deposits, part-payments)", () => {
  it("merges by method and allows paying exactly what's owed", () => {
    expect(
      planPartPayment(2000, [
        { method: "cash", amountCents: 500 },
        { method: "ecocash", amountCents: 1000, reference: " MP1 " },
        { method: "cash", amountCents: 500 },
        { method: "card", amountCents: 0 },
      ]),
    ).toEqual([
      { method: "cash", amountCents: 1000, reference: null },
      { method: "ecocash", amountCents: 1000, reference: "MP1" },
    ]);
  });

  it("allows nothing paid yet", () => {
    expect(planPartPayment(2000, [])).toEqual([]);
  });

  it("guards against overpaying", () => {
    expect(() => planPartPayment(2000, [{ method: "cash", amountCents: 2001 }])).toThrow(
      "That's $0.01 more than what's owed ($20.00)",
    );
    expect(() => planPartPayment(0, [{ method: "cash", amountCents: 1 }])).toThrow(AccountError);
  });
});

describe("allocatePayment", () => {
  const debts = [
    { saleId: "B", openedAt: "2026-12-05T10:00:00.000Z", balanceCents: 1000 },
    { saleId: "A", openedAt: "2026-12-01T10:00:00.000Z", balanceCents: 500 },
    { saleId: "C", openedAt: "2026-12-09T10:00:00.000Z", balanceCents: 0 },
  ];

  it("pays the oldest first", () => {
    expect(allocatePayment(debts, 800)).toEqual([
      { saleId: "A", amountCents: 500 },
      { saleId: "B", amountCents: 300 },
    ]);
    expect(allocatePayment(debts, 1500)).toEqual([
      { saleId: "A", amountCents: 500 },
      { saleId: "B", amountCents: 1000 },
    ]);
  });

  it("refuses more than they owe, and zero", () => {
    expect(() => allocatePayment(debts, 1501)).toThrow("$0.01 more than they owe ($15.00)");
    expect(() => allocatePayment(debts, 0)).toThrow(AccountError);
  });
});

describe("refundPayout", () => {
  it("a return comes off what's owed first", () => {
    expect(refundPayout(700, 300)).toBe(0);
    expect(refundPayout(200, 300)).toBe(100);
  });
  it("on a paid sale the whole refund is paid out", () => {
    expect(refundPayout(0, 300)).toBe(300);
  });
});

describe("lay-by completion and cancel", () => {
  it("completes only when paid in full", () => {
    expect(canCompleteLayby(1)).toBe(false);
    expect(canCompleteLayby(0)).toBe(true);
  });

  it("cancel refunds what Sammy chooses, up to what was paid", () => {
    expect(planLaybyCancel(1500, 1500)).toEqual({ refundCents: 1500, keptCents: 0 });
    expect(planLaybyCancel(1500, 1000)).toEqual({ refundCents: 1000, keptCents: 500 });
    expect(planLaybyCancel(0, 0)).toEqual({ refundCents: 0, keptCents: 0 });
    expect(() => planLaybyCancel(1500, 1501)).toThrow("They have only paid $15.00");
  });
});

describe("isOverdue", () => {
  it("is past due with money owed", () => {
    expect(isOverdue("2026-12-10", "2026-12-13", 100)).toBe(true);
    expect(isOverdue("2026-12-13", "2026-12-13", 100)).toBe(false);
    expect(isOverdue("2026-12-10", "2026-12-13", 0)).toBe(false);
    expect(isOverdue(null, "2026-12-13", 100)).toBe(false);
  });
});

describe("balanceMessage", () => {
  it("lists open items and the total", () => {
    const text = balanceMessage({
      customerName: "Rudo",
      businessName: "Sammy's Boutique",
      items: [
        {
          receiptNo: "P-0003",
          kind: "layby",
          openedOn: "2026-12-01",
          totalCents: 2000,
          paidCents: 500,
          balanceCents: 1500,
          dueDate: "2026-12-31",
        },
        {
          receiptNo: "P-0007",
          kind: "credit",
          openedOn: "2026-12-05",
          totalCents: 900,
          paidCents: 400,
          balanceCents: 500,
          dueDate: null,
        },
        {
          receiptNo: "P-0001",
          kind: "credit",
          openedOn: "2026-11-05",
          totalCents: 900,
          paidCents: 900,
          balanceCents: 0,
          dueDate: null,
        },
      ],
    });
    expect(text).toBe(
      [
        "Hi Rudo,",
        "",
        "Here's what's still open with Sammy's Boutique:",
        "",
        "• Lay-by P-0003 (1 Dec): $20.00, paid $5.00, *$15.00 to pay*, due 31 Dec",
        "• Credit P-0007 (5 Dec): $9.00, paid $4.00, *$5.00 to pay*",
        "",
        "*Total to pay: $20.00*",
        "",
        "Thank you!",
      ].join("\n"),
    );
  });

  it("says when they're all paid up", () => {
    expect(balanceMessage({ customerName: "Rudo", businessName: "SB", items: [] })).toBe(
      "Hi Rudo,\n\nYou're all paid up with SB. Thank you!",
    );
  });
});

describe("lay-by reservations in the ledger", () => {
  const mv = (
    type: LedgerMovement["type"],
    qty: number,
    cost: number | null = null,
    at = "2026-12-01T10:00:00.000Z",
  ): LedgerMovement => ({
    id: `${type}-${qty}-${at}`,
    occurredAt: at,
    qty,
    type,
    unitCostUsdCents: cost,
  });

  it("reduce available stock but not on hand (PLAN acceptance)", () => {
    const rows = [mv("opening", 10, 50), mv("layby_reserve", -3)];
    expect(stockOnHand(rows)).toBe(10);
    expect(stockReserved(rows)).toBe(3);
    expect(stockAvailable(rows)).toBe(7);
  });

  it("completion: release + sale; cancel: release only", () => {
    const opened = [mv("opening", 10, 50), mv("layby_reserve", -3)];
    const completed = [...opened, mv("layby_release", 3), mv("sale", -3)];
    expect([stockOnHand(completed), stockReserved(completed), stockAvailable(completed)]).toEqual([
      7, 0, 7,
    ]);
    const cancelled = [...opened, mv("layby_release", 3)];
    expect([stockOnHand(cancelled), stockReserved(cancelled), stockAvailable(cancelled)]).toEqual([
      10, 0, 10,
    ]);
  });

  it("never move the average cost", () => {
    const base = [
      mv("opening", 3, 100, "2026-12-01T00:00:00.000Z"),
      mv("purchase", 1, 103, "2026-12-03T00:00:00.000Z"),
    ];
    const withReserve = [
      mv("opening", 3, 100, "2026-12-01T00:00:00.000Z"),
      mv("layby_reserve", -3, null, "2026-12-02T00:00:00.000Z"),
      mv("purchase", 1, 103, "2026-12-03T00:00:00.000Z"),
      mv("layby_release", 3, null, "2026-12-04T00:00:00.000Z"),
    ];
    expect(averageCost(withReserve)).toBe(averageCost(base));
  });
});

describe("reports with lay-bys and credit", () => {
  it("a cancelled lay-by's kept deposit is income on the day it was cancelled", () => {
    const r = buildReport(
      {
        ...month,
        sales: [
          ...month.sales,
          {
            id: "LB",
            soldAt: "2026-12-20T10:00:00.000Z",
            kind: "layby",
            status: "cancelled",
            totalCents: 3000,
            customerId: "C1",
            customerName: "Rudo",
            keptCents: 500,
          },
        ],
      },
      DECEMBER,
    );
    expect(r.keptDepositsCents).toBe(500);
    // fixture revenue 28.50 + 5.00 kept; no cost of goods for it
    expect(r.revenueCents).toBe(3350);
    expect(r.cogsCents).toBe(1650);
    expect(r.salesCount).toBe(4);
    expect(r.daily.find((d) => d.date === "2026-12-20")).toEqual({
      date: "2026-12-20",
      revenueCents: 500,
      profitCents: 500,
    });
    expect(r.topCustomers[0]).toMatchObject({ name: "Rudo", revenueCents: 2050 });
  });

  it("the owed totals subtract refunds taken off a credit sale", () => {
    expect(
      outstandingBalances(
        [
          {
            id: "CR",
            kind: "credit",
            status: "partially_refunded",
            totalCents: 1000,
            refundedCents: 300,
          },
        ],
        [{ saleId: "CR", amountCents: 200 }],
      ),
    ).toEqual({ creditCents: 500, laybyCents: 0 });
  });
});
