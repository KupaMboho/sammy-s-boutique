import "react-native-get-random-values";
import { v7 as uuidv7 } from "uuid";
import type { BatchedWrite } from "@sammys/sync";
import { writeLocalBatch } from "../sync/writeLocal";

export interface ReservationLineInput {
  readonly variantId: string;
  readonly qty: number;
}

export interface CreateReservationInput {
  readonly storeId: string;
  readonly deviceId: string;
  readonly staffId: string;
  readonly customerId: string;
  /** YYYY-MM-DD */
  readonly collectionDate: string;
  /** YYYY-MM-DD — never before collectionDate; the cashier sets this explicitly
   * (no stored grace-period policy exists for reservations, unlike hire). */
  readonly expiresAt: string;
  readonly lines: readonly ReservationLineInput[];
}

export interface CreateReservationResult {
  readonly reservationId: string;
  readonly occurredAt: string;
}

/**
 * Commits a reservation: one `reservations` row, one `reservation_lines` +
 * one `reservation_hold` stock_movements row per line — all via writeLocal,
 * same shape as hireCheckout.ts. A reservation never carries pricing or a
 * sale/hire kind; it's purely "which variants, how many, held until when."
 */
export async function createReservation(input: CreateReservationInput): Promise<CreateReservationResult> {
  const occurredAt = new Date().toISOString();
  const reservationId = uuidv7();

  // One atomic bundle, parents before children — see writeLocalBatch/ADR-012.
  const writes: BatchedWrite[] = [];

  writes.push({ table: "reservations", payload: {
    id: reservationId,
    store_id: input.storeId,
    customer_id: input.customerId,
    status: "active",
    collection_date: input.collectionDate,
    expires_at: input.expiresAt,
    staff_id: input.staffId,
    created_at: occurredAt,
    updated_at: occurredAt,
  } });

  for (const line of input.lines) {
    writes.push({ table: "reservation_lines", payload: {
      id: uuidv7(),
      store_id: input.storeId,
      reservation_id: reservationId,
      variant_id: line.variantId,
      qty: line.qty,
      created_at: occurredAt,
    } });

    writes.push({ table: "stock_movements", payload: {
      id: uuidv7(),
      store_id: input.storeId,
      variant_id: line.variantId,
      reason: "reservation_hold",
      qty_delta: -line.qty,
      source_table: "reservations",
      source_id: reservationId,
      staff_id: input.staffId,
      device_id: input.deviceId,
      occurred_at: occurredAt,
      recorded_at: occurredAt,
    } });
  }

  await writeLocalBatch(writes);

  return { reservationId, occurredAt };
}
