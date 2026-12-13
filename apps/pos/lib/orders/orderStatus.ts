import "react-native-get-random-values";
import { v7 as uuidv7 } from "uuid";
import { type OrderState, type OrderStatus, canTransition } from "@sammys/core";
import { writeLocal } from "../sync/writeLocal";

export interface AdvanceOrderInput {
  readonly storeId: string;
  readonly deviceId: string;
  readonly staffId: string;
  readonly orderId: string;
  readonly order: OrderState;
  readonly next: OrderStatus;
  /** Set when a manager authorised this — cancellation, or an override. */
  readonly approvedByStaffId?: string | null;
  readonly reason?: string | null;
}

/**
 * Moves an order to its next status, refusing anything the lifecycle doesn't
 * allow.
 *
 * The guard is re-checked here rather than trusted from the screen: the UI only
 * offers legal transitions, but this is the one write path, and an order's
 * status is the one genuinely mutable thing in an otherwise append-only system
 * (rule 5). A stale screen must not be able to move an order sideways.
 *
 * Every change writes an `audit_log` row carrying before/after, because
 * "who marked this collected, and when?" is exactly the question asked when a
 * customer says they never received their order (spec §20).
 *
 * The status update and its audit row are two outbox entries rather than one
 * atomic batch: the batch RPC applies inserts, and this is an update. They're
 * queued in order, so the audit follows the change it describes.
 */
export async function advanceOrderStatus(input: AdvanceOrderInput): Promise<void> {
  const verdict = canTransition(input.order, input.next);
  if (verdict.kind === "blocked") throw new Error(verdict.reason);

  const now = new Date().toISOString();

  await writeLocal("orders", "update", {
    id: input.orderId,
    status: input.next,
    updated_at: now,
  });

  await writeLocal("audit_log", "insert", {
    id: uuidv7(),
    store_id: input.storeId,
    actor_staff_id: input.staffId,
    approver_staff_id: input.approvedByStaffId ?? null,
    device_id: input.deviceId,
    action: "order_status_changed",
    entity_table: "orders",
    entity_id: input.orderId,
    reason: input.reason ?? null,
    before_value: { status: input.order.status },
    after_value: { status: input.next },
    occurred_at: now,
    recorded_at: now,
  });
}
