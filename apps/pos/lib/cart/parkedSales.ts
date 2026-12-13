import "react-native-get-random-values";
import { v7 as uuidv7 } from "uuid";
import type { CartLineInput } from "@sammys/core";
import { getDb } from "../db";
import { writeLocal } from "../sync/writeLocal";
import type { CartLineState } from "./CartContext";

export interface ParkedSaleRow {
  id: string;
  label: string | null;
  cart: string;
  parked_at: string;
}

export async function parkSale(
  storeId: string,
  deviceId: string,
  staffId: string,
  lines: readonly CartLineInput[],
): Promise<void> {
  const now = new Date().toISOString();
  await writeLocal("parked_sales", "insert", {
    id: uuidv7(),
    store_id: storeId,
    device_id: deviceId,
    staff_id: staffId,
    label: null,
    cart: JSON.stringify(lines),
    parked_at: now,
  });
}

export async function listParkedSales(): Promise<readonly ParkedSaleRow[]> {
  const db = await getDb();
  return db.getAllAsync<ParkedSaleRow>(`select id, label, cart, parked_at from parked_sales order by parked_at desc`);
}

/** Resuming loads the cart back and leaves the parked row in place — no delete support in the sync engine yet, and a stray parked row is harmless clutter, not a correctness problem. */
export function parseParkedCart(row: ParkedSaleRow): readonly CartLineState[] {
  const lines = JSON.parse(row.cart) as CartLineInput[];
  return lines.map((line) => ({ ...line, key: `${line.variantId}-resumed-${row.id}` }));
}
