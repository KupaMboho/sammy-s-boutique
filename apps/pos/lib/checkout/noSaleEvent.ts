import "react-native-get-random-values";
import { v7 as uuidv7 } from "uuid";
import { writeLocal } from "../sync/writeLocal";

/**
 * Why the drawer was opened without a sale behind it.
 *
 * Fixed reasons rather than free text: this log is read at close, when the
 * count doesn't match takings, and "gave change" is only useful if it's the
 * same words every time. `other` carries a note for the cases the list doesn't
 * cover, rather than pretending the list is exhaustive.
 */
export type NoSaleReason = "change" | "float_in" | "float_out" | "check_note" | "other";

export const NO_SALE_REASONS: { readonly key: NoSaleReason; readonly label: string }[] = [
  { key: "change", label: "Giving change" },
  { key: "float_in", label: "Adding float" },
  { key: "float_out", label: "Removing cash" },
  { key: "check_note", label: "Checking a note" },
  { key: "other", label: "Other" },
];

/**
 * No-sale (drawer open with no transaction) is logged, not gated — BRIEF §7.1.
 *
 * Nothing physically opens: there is no drawer wired to this device (ADR-009
 * dropped the printer a drawer would kick from), so this is an honesty record
 * the cashier writes when they open it by hand. That makes the *reason* the
 * whole value of the entry — a bare timestamp tells you nothing at
 * reconciliation, which is the only moment anyone reads these.
 */
export async function logNoSale(
  storeId: string,
  deviceId: string,
  staffId: string,
  reason: NoSaleReason,
  note?: string,
): Promise<void> {
  const now = new Date().toISOString();
  await writeLocal("audit_log", "insert", {
    id: uuidv7(),
    store_id: storeId,
    actor_staff_id: staffId,
    device_id: deviceId,
    action: "no_sale",
    entity_table: "transactions",
    reason: note?.trim() ? `${reason}: ${note.trim()}` : reason,
    occurred_at: now,
    recorded_at: now,
  });
}
