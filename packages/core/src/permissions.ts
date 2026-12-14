/**
 * Who may do what (ADR-018). One table for the phone, the tablet and the admin
 * website, so a role means the same thing everywhere.
 *
 * Rows marked "approved" are the matrix agreed on 2026-12-15. Rows marked "OQ19"
 * were not in it: they hold a cautious default and are listed in OPEN_QUESTIONS.md
 * until the owner confirms them.
 */

export const ROLES = ["owner", "manager", "supervisor"] as const;
export type Role = (typeof ROLES)[number];

export const ROLE_LABELS: Record<Role, string> = {
  owner: "Owner",
  manager: "Manager",
  supervisor: "Supervisor",
};

export type Permission =
  // approved 2026-12-15
  | "view_dashboard"
  | "view_sales"
  | "view_costs"
  | "edit_products"
  | "count_stock"
  | "manage_customers"
  | "manage_purchases"
  | "manage_expenses"
  | "view_reports"
  | "manage_settings"
  | "manage_staff"
  // OQ19: not in the approved matrix; defaults to confirm
  | "sell"
  | "give_discount"
  | "take_payment"
  | "void_sale"
  | "refund_sale"
  | "cancel_layby"
  | "cash_up"
  | "opening_count";

const ALL: readonly Role[] = ROLES;
const OWNER_MANAGER: readonly Role[] = ["owner", "manager"];
const OWNER: readonly Role[] = ["owner"];

const MATRIX: Record<Permission, readonly Role[]> = {
  view_dashboard: ALL,
  view_sales: ALL,
  view_costs: OWNER_MANAGER,
  edit_products: OWNER_MANAGER,
  count_stock: ALL,
  manage_customers: ALL,
  manage_purchases: OWNER_MANAGER,
  manage_expenses: OWNER_MANAGER,
  view_reports: OWNER_MANAGER,
  manage_settings: OWNER,
  manage_staff: OWNER,

  sell: ALL,
  give_discount: ALL,
  take_payment: ALL,
  void_sale: OWNER_MANAGER,
  refund_sale: OWNER_MANAGER,
  cancel_layby: OWNER_MANAGER,
  cash_up: ALL,
  opening_count: OWNER_MANAGER,
};

/** Permissions that are defaults awaiting the owner's answer (OQ19). */
export const PERMISSIONS_TO_CONFIRM: readonly Permission[] = [
  "sell",
  "give_discount",
  "take_payment",
  "void_sale",
  "refund_sale",
  "cancel_layby",
  "cash_up",
  "opening_count",
];

export function isRole(value: unknown): value is Role {
  return typeof value === "string" && (ROLES as readonly string[]).includes(value);
}

/** Unknown or missing roles get nothing: a typo never grants access. */
export function can(role: Role | null | undefined, permission: Permission): boolean {
  if (!isRole(role)) return false;
  return MATRIX[permission].includes(role);
}

export function rolesWith(permission: Permission): readonly Role[] {
  return MATRIX[permission];
}

/**
 * The owner's staff row has this fixed id on every device and on the website, so
 * the copies merge on sync. It is seedId("staff", "owner") from the app
 * (apps/mobile/lib/db/seedId.ts); a test there checks the two agree.
 */
export const OWNER_STAFF_ID = "0421ff9c-66a9-5944-af9b-f87030149297";
