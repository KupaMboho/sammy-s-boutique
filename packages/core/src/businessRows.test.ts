import { describe, expect, it } from "vitest";
import { type PaymentRow, type RefundRow, type SaleRow, saleMoneyFromRows } from "./businessRows";

const sale = (id: string, over: Partial<SaleRow> = {}): SaleRow => ({
  id,
  deleted_at: null,
  receipt_no: id,
  sold_at: "2026-12-14T08:00:00.000Z",
  closed_at: null,
  kind: "sale",
  status: "completed",
  total_cents: 1000,
  customer_id: null,
  ...over,
});

const pay = (sale_id: string, amount_cents: number, over: Partial<PaymentRow> = {}): PaymentRow => ({
  id: `${sale_id}-${amount_cents}-${over.method ?? "cash"}-${over.kind ?? "payment"}`,
  deleted_at: null,
  sale_id,
  paid_at: "2026-12-14T08:00:00.000Z",
  method: "cash",
  amount_cents,
  kind: "payment",
  ...over,
});

const refund = (sale_id: string, amount_cents: number): RefundRow => ({
  id: `r-${sale_id}`,
  deleted_at: null,
  sale_id,
  refunded_at: "2026-12-14T09:00:00.000Z",
  amount_cents,
  restock: 1,
});

describe("saleMoneyFromRows", () => {
  it("splits a paid sale by method in method order", () => {
    const money = saleMoneyFromRows({
      sales: [sale("a")],
      payments: [pay("a", 400, { method: "ecocash" }), pay("a", 600)],
      refunds: [],
    });
    expect(money.get("a")).toEqual({
      paidCents: 1000,
      refundedCents: 0,
      balanceCents: 0,
      methods: [
        { method: "cash", amountCents: 600 },
        { method: "ecocash", amountCents: 400 },
      ],
    });
  });

  it("owes the rest on a credit sale, less refunds, never below zero", () => {
    const money = saleMoneyFromRows({
      sales: [sale("c", { kind: "credit", status: "open" }), sale("d", { kind: "credit" })],
      payments: [pay("c", 300), pay("d", 1000)],
      refunds: [refund("c", 200), refund("d", 250)],
    });
    expect(money.get("c")?.balanceCents).toBe(500);
    expect(money.get("d")?.balanceCents).toBe(0);
    expect(money.get("d")?.refundedCents).toBe(250);
  });

  it("owes nothing on a voided sale and leaves reversals out of the method split", () => {
    const money = saleMoneyFromRows({
      sales: [sale("v", { status: "voided" })],
      payments: [pay("v", 500), pay("v", -500, { kind: "refund" })],
      refunds: [],
    });
    expect(money.get("v")).toMatchObject({
      paidCents: 0,
      balanceCents: 0,
      methods: [{ method: "cash", amountCents: 500 }],
    });
  });

  it("skips soft-deleted rows", () => {
    const money = saleMoneyFromRows({
      sales: [sale("a"), sale("gone", { deleted_at: "2026-12-14T10:00:00.000Z" })],
      payments: [pay("a", 1000, { deleted_at: "2026-12-14T10:00:00.000Z" })],
      refunds: [],
    });
    expect(money.has("gone")).toBe(false);
    expect(money.get("a")?.balanceCents).toBe(1000);
  });
});
