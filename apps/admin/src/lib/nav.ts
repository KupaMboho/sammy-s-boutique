import { type Permission, type Role, can } from "@sammys/core";

export interface NavItem {
  readonly to: string;
  readonly label: string;
  readonly permission: Permission;
}

/** The side menu, in order. Each page is also guarded by the same permission. */
export const NAV: readonly NavItem[] = [
  { to: "/", label: "Dashboard", permission: "view_dashboard" },
  { to: "/sales", label: "Sales", permission: "view_sales" },
  { to: "/products", label: "Products", permission: "edit_products" },
  { to: "/stock", label: "Stock", permission: "count_stock" },
  { to: "/purchases", label: "Purchases", permission: "manage_purchases" },
  { to: "/customers", label: "Customers", permission: "manage_customers" },
  { to: "/expenses", label: "Expenses", permission: "manage_expenses" },
  { to: "/reports", label: "Reports", permission: "view_reports" },
  { to: "/settings", label: "Settings", permission: "manage_settings" },
  { to: "/staff", label: "Staff", permission: "manage_staff" },
  { to: "/devices", label: "Devices", permission: "manage_settings" },
];

export function navFor(role: Role): NavItem[] {
  return NAV.filter((item) => can(role, item.permission));
}
