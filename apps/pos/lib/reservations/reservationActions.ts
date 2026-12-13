import "react-native-get-random-values";
import { v7 as uuidv7 } from "uuid";
import { writeLocal } from "../sync/writeLocal";
import { getDb } from "../db";

interface ReservationLineRow {
  id: string;
  variant_id: string;
  qty: number;
}

async function releaseHold(
  reservationId: string,
  storeId: string,
  deviceId: string,
  staffId: string,
): Promise<void> {
  const db = await getDb();
  const lines = await db.getAllAsync<ReservationLineRow>(
    `select id, variant_id, qty from reservation_lines where reservation_id = $id`,
    { $id: reservationId },
  );
  const occurredAt = new Date().toISOString();

  for (const line of lines) {
    await writeLocal("stock_movements", "insert", {
      id: uuidv7(),
      store_id: storeId,
      variant_id: line.variant_id,
      reason: "reservation_release",
      qty_delta: line.qty,
      source_table: "reservations",
      source_id: reservationId,
      staff_id: staffId,
      device_id: deviceId,
      occurred_at: occurredAt,
      recorded_at: occurredAt,
    });
  }
}

interface ReservationActionInput {
  readonly reservationId: string;
  readonly storeId: string;
  readonly deviceId: string;
  readonly staffId: string;
}

/** Customer never came back to collect, and staff called it off explicitly. */
export async function cancelReservation(input: ReservationActionInput): Promise<void> {
  await releaseHold(input.reservationId, input.storeId, input.deviceId, input.staffId);
  await writeLocal("reservations", "update", {
    id: input.reservationId,
    status: "cancelled",
    updated_at: new Date().toISOString(),
  });
}

/** Past expires_at and nobody collected it — the same release, a different resulting status. */
export async function expireReservation(input: ReservationActionInput): Promise<void> {
  await releaseHold(input.reservationId, input.storeId, input.deviceId, input.staffId);
  await writeLocal("reservations", "update", {
    id: input.reservationId,
    status: "expired",
    updated_at: new Date().toISOString(),
  });
}

/**
 * The reservation's items are leaving the shelf via the sale/hire transaction's
 * own `sold`/`hire_out` movements now, so the hold has to let go the same way
 * cancel/expire release it — plus recording what it converted into.
 */
export async function convertReservation(
  input: ReservationActionInput & { readonly transactionId: string },
): Promise<void> {
  await releaseHold(input.reservationId, input.storeId, input.deviceId, input.staffId);
  await writeLocal("reservations", "update", {
    id: input.reservationId,
    status: "converted",
    converted_transaction_id: input.transactionId,
    updated_at: new Date().toISOString(),
  });
}
