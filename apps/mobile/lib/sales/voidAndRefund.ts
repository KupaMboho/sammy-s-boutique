import {
  type PaymentMethod,
  type RefundRequest,
  canRefund,
  canVoid,
  cleanReason,
  planRefund,
  refundPayout,
  voidReversals,
} from "@sammys/core";
import type { Db } from "../db/port";
import { type WriteContext, insertRow, shared, updateRow } from "../db/writeLocal";
import { SaleError } from "./completeSale";
import { loadSale, saleBalance } from "./loadSale";

/**
 * Void: the sale should never have happened. Every unit goes back to stock (a
 * `void` movement at the cost the sale took it out at), every payment is
 * reversed by a negative `refund` payment, and the header moves to `voided`
 * (a forward-only status change, ADR-004). Nothing is deleted (rule 7).
 */
export async function voidSale(
  db: Db,
  ctx: WriteContext,
  saleId: string,
  rawReason: string,
): Promise<void> {
  const reason = cleanReason(rawReason);
  if (!reason) throw new SaleError("Say why the sale is being voided");

  await db.transaction(async () => {
    const sale = await loadSale(db, saleId);
    if (!sale) throw new SaleError("Sale not found");
    if (!canVoid(sale.status)) {
      throw new SaleError(
        sale.status === "voided"
          ? "This sale is already voided"
          : "A sale with refunds can't be voided; refund the rest instead",
      );
    }

    for (const line of sale.lines) {
      await insertRow(db, ctx, "stock_movements", {
        id: ctx.newId(),
        ...shared(ctx),
        product_id: line.productId,
        occurred_at: ctx.now,
        qty: line.qty,
        type: "void",
        unit_cost_usd_cents: line.unitCostCents,
        ref_table: "sale_lines",
        ref_id: line.id,
        reason,
      });
    }

    const received = sale.payments.filter((p) => p.kind === "payment");
    for (const reversal of voidReversals(received)) {
      await insertRow(db, ctx, "payments", {
        id: ctx.newId(),
        ...shared(ctx),
        sale_id: saleId,
        paid_at: ctx.now,
        method: reversal.method,
        amount_cents: reversal.amountCents,
        tendered_cents: null,
        change_cents: null,
        reference: `Void: ${reason}`,
        kind: "refund",
      });
    }

    await updateRow(db, ctx, "sales", saleId, { status: "voided", void_reason: reason });
  });
}

export interface RefundInput {
  readonly saleId: string;
  readonly lines: readonly RefundRequest[];
  readonly reason: string;
  /** Goods are resaleable: put them back in stock. */
  readonly restock: boolean;
  readonly method: PaymentMethod;
}

/**
 * Refund some or all of what is left on a sale. Writes the refund and its lines,
 * one negative payment for the money handed back, `refund` stock movements when
 * the goods are resaleable, and moves the header to `partially_refunded` or
 * `refunded`. Amounts are apportioned so refunds of a line add up to exactly
 * what was paid for it (core/sales.ts).
 */
export async function refundSale(
  db: Db,
  ctx: WriteContext,
  input: RefundInput,
): Promise<{
  readonly refundId: string;
  readonly amountCents: number;
  /** Money handed back; less than amountCents when the return came off a balance owed. */
  readonly paidOutCents: number;
}> {
  const reason = cleanReason(input.reason);
  if (!reason) throw new SaleError("Say why the items came back");

  const refundId = ctx.newId();
  let amountCents = 0;
  let paidOutCents = 0;

  await db.transaction(async () => {
    const sale = await loadSale(db, input.saleId);
    if (!sale) throw new SaleError("Sale not found");
    if (!canRefund(sale.status)) throw new SaleError("Nothing left to refund on this sale");

    const plan = planRefund(
      sale.lines.map((l) => ({
        saleLineId: l.id,
        soldQty: l.qty,
        refundedQty: l.refundedQty,
        lineTotalCents: l.lineTotalCents,
      })),
      input.lines,
    );
    amountCents = plan.amountCents;

    await insertRow(db, ctx, "refunds", {
      id: refundId,
      ...shared(ctx),
      sale_id: input.saleId,
      refunded_at: ctx.now,
      reason,
      amount_cents: plan.amountCents,
      restock: input.restock ? 1 : 0,
    });

    for (const line of plan.lines) {
      const saleLine = sale.lines.find((l) => l.id === line.saleLineId)!;
      await insertRow(db, ctx, "refund_lines", {
        id: ctx.newId(),
        ...shared(ctx),
        refund_id: refundId,
        sale_line_id: line.saleLineId,
        qty: line.qty,
        amount_cents: line.amountCents,
      });
      if (input.restock) {
        await insertRow(db, ctx, "stock_movements", {
          id: ctx.newId(),
          ...shared(ctx),
          product_id: saleLine.productId,
          occurred_at: ctx.now,
          qty: line.qty,
          type: "refund",
          unit_cost_usd_cents: saleLine.unitCostCents,
          ref_table: "refunds",
          ref_id: refundId,
          reason,
        });
      }
    }

    // A return first comes off what the customer still owes (credit sales);
    // only the rest is handed back as money (ADR-016).
    const payout = refundPayout(saleBalance(sale), plan.amountCents);
    paidOutCents = payout;
    if (payout > 0) {
      await insertRow(db, ctx, "payments", {
        id: ctx.newId(),
        ...shared(ctx),
        sale_id: input.saleId,
        paid_at: ctx.now,
        method: input.method,
        amount_cents: -payout,
        tendered_cents: null,
        change_cents: null,
        reference: `Refund: ${reason}`,
        kind: "refund",
      });
    }

    await updateRow(db, ctx, "sales", input.saleId, { status: plan.statusAfter });
  });

  return { refundId, amountCents, paidOutCents };
}
