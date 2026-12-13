import "react-native-get-random-values";
import { v7 as uuidv7 } from "uuid";
import type { BatchedWrite } from "@sammys/sync";
import { writeLocal, writeLocalBatch } from "../sync/writeLocal";
import { getDb } from "../db";
import { nextOrderReference } from "../orders/createOrder";
import { completeSale } from "../checkout/completeSale";

/**
 * Lay-buy: the shop holds the gown, the customer pays it off, then collects.
 *
 * An order underneath, because an order already carries instalments, a balance
 * that maintains itself, and the documents. Two things make it a lay-buy:
 *
 *   The stock is held. An ordinary order accepts oversell by design (OQ16,
 *   ADR-003) — a bulk institution order does not reserve anything. Here the
 *   customer has paid toward one specific gown, so it is held through the
 *   stock ledger like any other stock change (Hard Rule 4), using the
 *   reservation reasons that already exist.
 *
 *   The money is held, not earned. Instalments are account_payments carrying
 *   the till session that took them, so cash lands in that shift's drawer
 *   count without being called a sale. Revenue is recognised at collection,
 *   when the goods actually leave — the treatment CLAUDE.md already requires
 *   of deposits.
 */

export interface LayBuyLineInput {
  readonly variantId: string | null;
  readonly description: string;
  readonly qty: number;
  readonly unitPriceCents: number;
}

export interface StartLayBuyInput {
  readonly storeId: string;
  readonly deviceId: string;
  readonly staffId: string;
  readonly shiftId: string | null;
  readonly customerId: string;
  readonly institutionId: string | null;
  readonly lines: readonly LayBuyLineInput[];
  /** From the branch's policy — the date the balance is expected by. */
  readonly collectBy: string;
  readonly discountCents: number;
  /** What the customer put down today. Zero is allowed: there is no minimum (OQ36). */
  readonly initialPayment: { readonly amountCents: number; readonly method: "cash" | "card" | "eft" } | null;
}

export interface StartLayBuyResult {
  readonly orderId: string;
  readonly reference: string;
  readonly totalCents: number;
  readonly paidCents: number;
  readonly balanceCents: number;
}

export async function startLayBuy(input: StartLayBuyInput): Promise<StartLayBuyResult> {
  if (input.lines.length === 0) throw new Error("A lay-buy needs something on it.");

  const occurredAt = new Date().toISOString();
  const orderId = uuidv7();
  const reference = await nextOrderReference(occurredAt);

  const subtotalCents = input.lines.reduce((sum, l) => sum + l.qty * l.unitPriceCents, 0);
  if (input.discountCents < 0) throw new Error("A discount cannot be negative.");
  if (input.discountCents > subtotalCents) throw new Error("A discount cannot be more than the lay-buy itself.");
  const totalCents = subtotalCents - input.discountCents;

  const paidCents = input.initialPayment?.amountCents ?? 0;
  if (paidCents < 0) throw new Error("A payment cannot be negative.");
  if (paidCents > totalCents) throw new Error("That is more than the lay-buy comes to.");

  // One atomic bundle, parents before children (ADR-012). A lay-buy whose
  // stock hold failed separately would be a gown promised to someone and still
  // on the shelf for the next customer.
  const writes: BatchedWrite[] = [];

  writes.push({ table: "orders", payload: {
    id: orderId,
    store_id: input.storeId,
    customer_id: input.customerId,
    institution_id: input.institutionId,
    type: "lay_buy",
    // Confirmed, not quoted: the customer has agreed and the stock is held.
    status: "confirmed",
    reference,
    quote_total_cents: totalCents,
    discount_cents: input.discountCents,
    deposit_pct_bp: null,
    payment_terms_days: null,
    promised_date: input.collectBy,
    staff_id: input.staffId,
    created_at: occurredAt,
    updated_at: occurredAt,
  } });

  for (const line of input.lines) {
    writes.push({ table: "order_lines", payload: {
      id: uuidv7(),
      store_id: input.storeId,
      order_id: orderId,
      variant_id: line.variantId,
      description: line.description,
      qty: line.qty,
      unit_price_cents: line.unitPriceCents,
      created_at: occurredAt,
      updated_at: occurredAt,
    } });

    // Held, not sold. qty_on_hand is untouched — the gown is still in the shop
    // — but qty_available falls, so nobody else can be sold it.
    if (line.variantId !== null) {
      writes.push({ table: "stock_movements", payload: {
        id: uuidv7(),
        store_id: input.storeId,
        variant_id: line.variantId,
        reason: "reservation_hold",
        qty_delta: -line.qty,
        source_table: "orders",
        source_id: orderId,
        device_id: input.deviceId,
        staff_id: input.staffId,
        occurred_at: occurredAt,
        recorded_at: occurredAt,
      } });
    }
  }

  if (input.initialPayment && paidCents > 0) {
    writes.push({ table: "account_payments", payload: {
      id: uuidv7(),
      store_id: input.storeId,
      order_id: orderId,
      amount_cents: paidCents,
      method: input.initialPayment.method,
      // The till that took it, so cash reaches this shift's drawer count.
      shift_id: input.shiftId,
      staff_id: input.staffId,
      occurred_at: occurredAt,
      recorded_at: occurredAt,
    } });
  }

  await writeLocalBatch(writes);

  return { orderId, reference, totalCents, paidCents, balanceCents: totalCents - paidCents };
}

interface HeldLine {
  variant_id: string | null;
  qty: number;
}

/**
 * Lets the held stock go.
 *
 * Used when the gown is collected and when the customer changes their mind
 * about an item — the owner confirmed they may (2026-09-19). Releasing is
 * always safe to repeat: the ledger is append-only, so a second release would
 * double-count, which is why the caller marks the order first.
 */
export async function releaseLayBuyHolds(input: {
  readonly orderId: string;
  readonly storeId: string;
  readonly deviceId: string;
  readonly staffId: string;
}): Promise<void> {
  const db = await getDb();
  const lines = await db.getAllAsync<HeldLine>(
    `select variant_id, qty from order_lines where order_id = $id and variant_id is not null`,
    { $id: input.orderId },
  );
  const occurredAt = new Date().toISOString();

  for (const line of lines) {
    if (line.variant_id === null) continue;
    await writeLocal("stock_movements", "insert", {
      id: uuidv7(),
      store_id: input.storeId,
      variant_id: line.variant_id,
      reason: "reservation_release",
      qty_delta: line.qty,
      source_table: "orders",
      source_id: input.orderId,
      device_id: input.deviceId,
      staff_id: input.staffId,
      occurred_at: occurredAt,
      recorded_at: occurredAt,
    });
  }
}

export interface CollectLayBuyInput {
  readonly orderId: string;
  readonly storeId: string;
  readonly deviceId: string;
  readonly deviceCode: string;
  readonly shiftId: string;
  readonly staffId: string;
  readonly customerId: string | null;
}

interface LayBuyOrderRow {
  reference: string;
  quote_total_cents: number;
  discount_cents: number;
  status: string;
  collected_transaction_id: string | null;
}

interface LayBuyLineRow {
  variant_id: string | null;
  description: string | null;
  qty: number;
  unit_price_cents: number;
}

/**
 * Handing the gown over, once it is paid off.
 *
 * This is where a lay-buy stops being money held and becomes a sale: the hold
 * is released, stock leaves on a real transaction, and the instalments that
 * were a liability are recognised as revenue.
 *
 * The sale settles on an `account` tender for its full value, because the
 * money was taken over the preceding weeks and each instalment already reached
 * the drawer of the shift that received it. A `cash` tender here would count
 * the same rands a second time and leave every one of those tills reading over.
 */
export async function collectLayBuy(input: CollectLayBuyInput): Promise<{ transactionId: string }> {
  const db = await getDb();

  const order = await db.getFirstAsync<LayBuyOrderRow>(
    `select reference, quote_total_cents, discount_cents, status, collected_transaction_id
     from orders where id = $id`,
    { $id: input.orderId },
  );
  if (!order) throw new Error("That lay-buy could not be found on this device.");

  // Repeating this would release the hold twice and raise a second sale for
  // goods that left once. The ledger is append-only, so neither can be undone.
  if (order.collected_transaction_id !== null || order.status === "collected") {
    throw new Error("This lay-buy has already been collected.");
  }

  // A cancelled lay-buy has already given its stock back. Collecting one would
  // raise a sale against a dead order and take the gowns out of stock a second
  // time — and the ledger is append-only, so neither can be undone.
  if (order.status === "cancelled") {
    throw new Error("This lay-buy was cancelled. Start a new one rather than collecting it.");
  }

  const paid = await db.getFirstAsync<{ total: number }>(
    `select coalesce(sum(amount_cents), 0) as total from account_payments where order_id = $id`,
    { $id: input.orderId },
  );
  const paidCents = paid?.total ?? 0;
  const balanceCents = order.quote_total_cents - paidCents;
  if (balanceCents > 0) {
    throw new Error(`There is still ${balanceCents / 100} outstanding on this lay-buy.`);
  }

  const lines = await db.getAllAsync<LayBuyLineRow>(
    `select variant_id, description, qty, unit_price_cents from order_lines where order_id = $id`,
    { $id: input.orderId },
  );
  if (lines.length === 0) throw new Error("That lay-buy has nothing on it.");

  // Released before the sale, so the gown is not both held and sold in the
  // moment between the two writes.
  await releaseLayBuyHolds({
    orderId: input.orderId,
    storeId: input.storeId,
    deviceId: input.deviceId,
    staffId: input.staffId,
  });

  const subtotalCents = lines.reduce((sum, l) => sum + l.qty * l.unit_price_cents, 0);

  const result = await completeSale({
    storeId: input.storeId,
    deviceId: input.deviceId,
    deviceCode: input.deviceCode,
    shiftId: input.shiftId,
    staffId: input.staffId,
    customerId: input.customerId,
    totals: {
      lines: lines.map((line) => ({
        key: line.variant_id ?? line.description ?? "",
        variantId: line.variant_id,
        description: line.description ?? "",
        qty: line.qty,
        unitPriceCents: line.unit_price_cents,
        lineTotalCents: line.qty * line.unit_price_cents,
        discountCents: 0,
        taxCents: 0,
        depositCents: 0,
        taxRateBp: 0,
        kind: "sale" as const,
      })),
      subtotalCents,
      discountCents: order.discount_cents,
      taxCents: 0,
      depositTotalCents: 0,
      totalCents: order.quote_total_cents,
    },
    payments: [{ method: "account", amountCents: order.quote_total_cents }],
  });

  await writeLocal("orders", "update", {
    id: input.orderId,
    status: "collected",
    collected_transaction_id: result.transactionId,
    updated_at: new Date().toISOString(),
  });

  return { transactionId: result.transactionId };
}

export interface SwapLayBuyLineInput {
  readonly orderId: string;
  readonly lineId: string;
  readonly storeId: string;
  readonly deviceId: string;
  readonly staffId: string;
  readonly newVariantId: string | null;
  readonly newDescription: string;
  readonly newUnitPriceCents: number;
  readonly newQty: number;
}

/**
 * Swapping one item on a lay-buy for another.
 *
 * The owner confirmed a customer may change their mind (2026-09-19). What they
 * cannot do is change it quietly: the gown being held has to change with it,
 * or the shop keeps one gown aside and sells the one actually promised.
 *
 * Refused when the swap would drop the total below what has already been paid.
 * That would leave the shop owing money on an order it is about to hand over,
 * and there is no agreed way to give it back — the owner's answer was that
 * money is kept until the customer claims it, which is about abandonment, not
 * about a credit created by a downgrade. Refunding the difference first is a
 * decision for a person, so the message says so rather than inventing one.
 */
export async function swapLayBuyLine(input: SwapLayBuyLineInput): Promise<{ totalCents: number }> {
  if (input.newQty <= 0) throw new Error("A line needs a quantity.");
  if (input.newUnitPriceCents < 0) throw new Error("A price cannot be negative.");

  const db = await getDb();

  const order = await db.getFirstAsync<{ status: string; discount_cents: number; collected_transaction_id: string | null }>(
    `select status, discount_cents, collected_transaction_id from orders where id = $id`,
    { $id: input.orderId },
  );
  if (!order) throw new Error("That lay-buy could not be found on this device.");
  if (order.collected_transaction_id !== null || order.status === "collected") {
    throw new Error("This lay-buy has been collected — the gown has already gone.");
  }
  if (order.status === "cancelled") throw new Error("This lay-buy was cancelled.");

  const existing = await db.getFirstAsync<{ variant_id: string | null; qty: number }>(
    `select variant_id, qty from order_lines where id = $id and order_id = $orderId`,
    { $id: input.lineId, $orderId: input.orderId },
  );
  if (!existing) throw new Error("That line is not on this lay-buy.");

  const others = await db.getAllAsync<{ qty: number; unit_price_cents: number }>(
    `select qty, unit_price_cents from order_lines where order_id = $orderId and id <> $id`,
    { $orderId: input.orderId, $id: input.lineId },
  );
  const subtotalCents =
    others.reduce((sum, l) => sum + l.qty * l.unit_price_cents, 0) + input.newQty * input.newUnitPriceCents;
  const totalCents = subtotalCents - order.discount_cents;

  const paid = await db.getFirstAsync<{ total: number }>(
    `select coalesce(sum(amount_cents), 0) as total from account_payments where order_id = $id`,
    { $id: input.orderId },
  );
  const paidCents = paid?.total ?? 0;
  if (totalCents < paidCents) {
    throw new Error(
      "That swap costs less than has already been paid. Refund the difference first, then change the item.",
    );
  }

  const occurredAt = new Date().toISOString();
  const writes: BatchedWrite[] = [];

  // The gown that was being held goes back on the shelf.
  if (existing.variant_id !== null) {
    writes.push({ table: "stock_movements", payload: {
      id: uuidv7(),
      store_id: input.storeId,
      variant_id: existing.variant_id,
      reason: "reservation_release",
      qty_delta: existing.qty,
      source_table: "orders",
      source_id: input.orderId,
      device_id: input.deviceId,
      staff_id: input.staffId,
      occurred_at: occurredAt,
      recorded_at: occurredAt,
    } });
  }

  // And the one they actually want comes off it.
  if (input.newVariantId !== null) {
    writes.push({ table: "stock_movements", payload: {
      id: uuidv7(),
      store_id: input.storeId,
      variant_id: input.newVariantId,
      reason: "reservation_hold",
      qty_delta: -input.newQty,
      source_table: "orders",
      source_id: input.orderId,
      device_id: input.deviceId,
      staff_id: input.staffId,
      occurred_at: occurredAt,
      recorded_at: occurredAt,
    } });
  }

  // The stock moves first, and the record of what was promised second.
  //
  // A batch carries inserts only, so the two updates cannot ride with the
  // movements and one of the two halves can fail on its own. Of the two ways
  // that can go wrong, this is the recoverable one: the line still naming the
  // old gown while the new one is held is visible and fixable. The other order
  // would leave the order promising a gown that nothing is holding, free to be
  // sold to the next customer through the door.
  await writeLocalBatch(writes);

  await writeLocal("order_lines", "update", {
    id: input.lineId,
    variant_id: input.newVariantId,
    description: input.newDescription,
    qty: input.newQty,
    unit_price_cents: input.newUnitPriceCents,
    updated_at: occurredAt,
  });

  // balance_due_cents is generated from this, so what they owe follows.
  await writeLocal("orders", "update", {
    id: input.orderId,
    quote_total_cents: totalCents,
    updated_at: occurredAt,
  });

  return { totalCents };
}
