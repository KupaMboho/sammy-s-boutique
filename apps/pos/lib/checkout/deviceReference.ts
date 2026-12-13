import { formatReceiptReference, receiptReferenceSequence, saDayStamp } from "@sammys/core";
import { getDb } from "../db";

/**
 * The next receipt reference for this device today.
 *
 * Purely local: sequential numbering cannot be generated offline (BRIEF §5.2),
 * and the server assigns the authoritative invoice number on sync.
 *
 * Taken from the highest sequence already used today, not from a row count.
 * A count assumes the local table holds every transaction of the day, and two
 * things break that assumption:
 *
 *   - the day was counted in UTC while the reference prints the South African
 *     date, so the two disagreed for the two hours after midnight SAST;
 *   - a count is one short for every row the device does not hold, which is
 *     every row on a tablet whose database was cleared.
 *
 * Either way the counter restarts and hands out a reference the server already
 * has under `transactions_device_ref_uq`, and the whole sale is refused. Taking
 * the maximum is right whenever the rows are there, and is no worse than a
 * count when they are not.
 *
 * Shared by completeSale and hireCheckout — a hire counts against the same
 * per-device daily sequence as a sale. Both are "the Nth thing rung up on this
 * tablet today".
 */
export async function nextDeviceReference(
  deviceId: string,
  deviceCode: string,
  occurredAt: string,
): Promise<string> {
  const db = await getDb();
  const at = new Date(occurredAt);
  // The same day the reference itself will carry, so the sequence resets when
  // the printed date does and not two hours later.
  const day = saDayStamp(at);

  const rows = await db.getAllAsync<{ device_reference: string }>(
    `select device_reference from transactions where device_id = $deviceId`,
    { $deviceId: deviceId },
  );

  let highest = 0;
  for (const row of rows) {
    const sequence = receiptReferenceSequence(row.device_reference, deviceCode, day);
    if (sequence > highest) highest = sequence;
  }

  return formatReceiptReference({ deviceCode, occurredAt: at, localSequence: highest + 1 });
}
