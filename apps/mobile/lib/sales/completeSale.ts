import {
  type DiscountInput,
  type MultiBuyRule,
  type TenderEntry,
  computeCart,
  formatReceiptNo,
  settleTenders,
} from "@sammys/core";
import type { Db } from "../db/port";
import { type WriteContext, insertRow, shared } from "../db/writeLocal";
import { costForSale } from "../stock/costs";

export interface SaleDraftLine {
  readonly productId: string;
  readonly name: string;
  readonly qty: number;
  readonly unitPriceCents: number;
  readonly multiBuy: MultiBuyRule | null;
  readonly lineDiscount: DiscountInput | null;
}

export interface SaleDraft {
  readonly lines: readonly SaleDraftLine[];
  readonly cartDiscount: DiscountInput | null;
  readonly customerId: string | null;
  readonly locationNote: string | null;
  readonly tenders: readonly TenderEntry[];
}

export interface CompletedSale {
  readonly saleId: string;
  readonly receiptNo: string;
  readonly totalCents: number;
  readonly changeCents: number;
}

export class SaleError extends Error {
  override name = "SaleError";
}

/**
 * Completes a sale in one SQLite transaction: the sale, its lines (price and cost
 * snapshot, rule 3), its payments, one `sale` stock movement per line, the next
 * receipt number, and an outbox entry for every row. A crash leaves all or none.
 *
 * Never waits on the network and never checks stock (ADR-007): Sammy is holding
 * the item, so the sale goes through and a negative count shows up as "recount".
 */
export async function completeSale(
  db: Db,
  ctx: WriteContext,
  draft: SaleDraft,
): Promise<CompletedSale> {
  if (draft.lines.length === 0) throw new SaleError("The cart is empty");

  const cart = computeCart(
    draft.lines.map((line) => ({
      key: line.productId,
      qty: line.qty,
      unitPriceCents: line.unitPriceCents,
      multiBuy: line.multiBuy,
      lineDiscount: line.lineDiscount,
    })),
    draft.cartDiscount,
  );
  const settlement = settleTenders(cart.totalCents, draft.tenders);
  if (!settlement.ok)
    throw new SaleError(`Payment does not match the total (${settlement.reason})`);

  const saleId = ctx.newId();
  let receiptNo = "";

  await db.transaction(async () => {
    const device = await db.first<{ receipt_prefix: string; next_receipt_seq: number }>(
      "select receipt_prefix, next_receipt_seq from _device where id = $id",
      { $id: ctx.deviceId },
    );
    if (!device) throw new SaleError("This device is not set up");
    receiptNo = formatReceiptNo(device.receipt_prefix, device.next_receipt_seq);
    await db.run("update _device set next_receipt_seq = next_receipt_seq + 1 where id = $id", {
      $id: ctx.deviceId,
    });

    await insertRow(db, ctx, "sales", {
      id: saleId,
      ...shared(ctx),
      receipt_no: receiptNo,
      sold_at: ctx.now,
      customer_id: draft.customerId,
      location_note: draft.locationNote?.trim() || null,
      kind: "sale",
      status: "completed",
      subtotal_cents: cart.subtotalCents,
      line_discount_cents: cart.lineDiscountCents,
      cart_discount_cents: cart.cartDiscountCents,
      total_cents: cart.totalCents,
      due_date: null,
      void_reason: null,
    });

    for (const [index, priced] of cart.lines.entries()) {
      const input = draft.lines[index]!;
      const cost = await costForSale(db, input.productId);
      const lineId = ctx.newId();
      await insertRow(db, ctx, "sale_lines", {
        id: lineId,
        ...shared(ctx),
        sale_id: saleId,
        product_id: input.productId,
        product_name: input.name,
        qty: priced.qty,
        unit_price_usd_cents: priced.unitPriceCents,
        unit_cost_usd_cents: cost.costCents,
        cost_source: cost.source,
        price_rule_id: priced.multibuyDiscountCents > 0 ? (input.multiBuy?.id ?? null) : null,
        multibuy_discount_cents: priced.multibuyDiscountCents,
        // The line's own discount. Its share of the cart discount is not stored:
        // it is gross − multi-buy − line discount − line total.
        line_discount_cents: priced.lineDiscountCents,
        line_total_cents: priced.lineTotalCents,
      });
      await insertRow(db, ctx, "stock_movements", {
        id: ctx.newId(),
        ...shared(ctx),
        product_id: input.productId,
        occurred_at: ctx.now,
        qty: -priced.qty,
        type: "sale",
        unit_cost_usd_cents: cost.costCents,
        ref_table: "sale_lines",
        ref_id: lineId,
        reason: null,
      });
    }

    for (const payment of settlement.payments) {
      await insertRow(db, ctx, "payments", {
        id: ctx.newId(),
        ...shared(ctx),
        sale_id: saleId,
        paid_at: ctx.now,
        method: payment.method,
        amount_cents: payment.amountCents,
        tendered_cents: payment.tenderedCents,
        change_cents: payment.changeCents,
        reference: payment.reference,
        kind: "payment",
      });
    }
  });

  return { saleId, receiptNo, totalCents: cart.totalCents, changeCents: settlement.changeCents };
}
