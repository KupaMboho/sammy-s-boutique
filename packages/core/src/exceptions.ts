/**
 * What counts as an "exception" — something a manager should look at today.
 *
 * BRIEF §9 defines the exceptions report as "oversells, variances, voids,
 * overrides". Oversells, variances and voids each have their own table to count
 * from; overrides do not. They live in `audit_log`, which also carries routine
 * events that are emphatically not exceptions.
 *
 * Both the dashboard tile and the exceptions report previously counted *every*
 * `audit_log` row as an override, which produced two wrong numbers:
 *
 *  - every void was counted twice, once from `transactions.type = 'void'` and
 *    again from its own `void_sale` audit row;
 *  - moving an order along its normal workflow (`order_status_changed`) raised
 *    a red "manager overrides today" banner.
 *
 * A metric whose job is to be believed on a busy graduation day cannot cry
 * wolf, so the classification lives here — one list, shared by both screens,
 * rather than a filter duplicated in two queries that already drifted apart.
 */

/** Every `action` value written to `audit_log` anywhere in the system. */
export type AuditAction =
  | "discount_applied"
  | "refund"
  | "hire_write_off"
  | "void_sale"
  | "no_sale"
  | "order_status_changed";

/**
 * Audit actions that are overrides: a privileged action, taken with a reason,
 * that a cashier could not take alone.
 *
 * Deliberately excluded:
 *  - `void_sale` — a real exception, but counted from `transactions` so it is
 *    not counted twice here.
 *  - `no_sale` — opening the drawer without a sale. Tracked with a reason and
 *    worth reviewing, but not one of BRIEF §9's four categories; see OQ27.
 *  - `order_status_changed` — routine workflow, not an exception at all.
 */
export const OVERRIDE_AUDIT_ACTIONS: readonly AuditAction[] = [
  "discount_applied",
  "refund",
  "hire_write_off",
] as const;

/** True when an `audit_log` row represents a manager override. */
export function isOverrideAction(action: string): boolean {
  return (OVERRIDE_AUDIT_ACTIONS as readonly string[]).includes(action);
}

/** Human labels for the override actions, for report rows and CSV exports. */
const OVERRIDE_ACTION_LABEL: Record<string, string> = {
  discount_applied: "Discount applied",
  refund: "Refund",
  hire_write_off: "Hire written off",
};

export function overrideActionLabel(action: string): string {
  return OVERRIDE_ACTION_LABEL[action] ?? action;
}
