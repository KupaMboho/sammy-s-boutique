import type { ReceiptData } from "@sammys/core";
import { getDb } from "../db";
import type { StoreRow } from "../useStore";
import { buildReceiptStore } from "./receiptStore";

interface TxnRow {
  id: string;
  device_reference: string;
  server_invoice_no: number | null;
  staff_id: string;
  subtotal_cents: number;
  discount_cents: number;
  tax_cents: number;
  deposit_total_cents: number;
  total_cents: number;
  occurred_at: string;
}

/** Rebuilds a receipt from local data for reprint — no network needed (CLAUDE.md rule 9). */
export async function loadReceiptData(transactionId: string, store: StoreRow | null): Promise<ReceiptData | null> {
  const db = await getDb();

  const txn = await db.getFirstAsync<TxnRow>(`select * from transactions where id = $id`, {
    $id: transactionId,
  });
  if (!txn) return null;

  const [staff, lines, payments] = await Promise.all([
    db.getFirstAsync<{ full_name: string }>(`select full_name from staff where id = $id`, { $id: txn.staff_id }),
    db.getAllAsync<{
      description: string | null;
      qty: number;
      unit_price_cents: number;
      discount_cents: number;
      line_total_cents: number;
    }>(
      `select description, qty, unit_price_cents, discount_cents, (qty * unit_price_cents - discount_cents + tax_cents) as line_total_cents
       from transaction_lines where transaction_id = $id order by sort_order`,
      { $id: transactionId },
    ),
    db.getAllAsync<{
      method: string;
      amount_cents: number;
      tendered_cents: number | null;
      change_cents: number | null;
    }>(`select method, amount_cents, tendered_cents, change_cents from payments where transaction_id = $id`, {
      $id: transactionId,
    }),
  ]);

  return {
    // buildReceiptStore, not a second copy of the same mapping. This was
    // duplicated, and the duplicate hardcoded `logoDataUri: null` — so a
    // reprinted receipt came out without the branch logo that the original had.
    // One mapping means the next field added cannot go missing from one path.
    store: buildReceiptStore(store),
    deviceReference: txn.device_reference,
    serverInvoiceNo: txn.server_invoice_no,
    occurredAt: new Date(txn.occurred_at),
    cashierName: staff?.full_name ?? "—",
    lines: lines.map((line) => ({
      description: line.description ?? "",
      qty: line.qty,
      unitPriceCents: line.unit_price_cents,
      discountCents: line.discount_cents,
      lineTotalCents: line.line_total_cents,
    })),
    subtotalCents: txn.subtotal_cents,
    discountCents: txn.discount_cents,
    taxCents: txn.tax_cents,
    totalCents: txn.total_cents,
    payments: payments.map((payment) => ({
      method: payment.method as ReceiptData["payments"][number]["method"],
      amountCents: payment.amount_cents,
      tenderedCents: payment.tendered_cents,
      changeCents: payment.change_cents,
    })),
    hire: null,
  };
}
