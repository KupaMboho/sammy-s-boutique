import { type Permission, type Role, can } from "@sammys/core";
import {
  BarChart3,
  Boxes,
  LayoutDashboard,
  type LucideIcon,
  Receipt,
  Settings,
  Smartphone,
  Sparkles,
  Truck,
  UserCog,
  Users,
  Wallet,
} from "lucide-react";

export interface NavItem {
  readonly to: string;
  readonly label: string;
  readonly permission: Permission;
  readonly icon: LucideIcon;
}

/** The side menu, in order. Each page is also guarded by the same permission. */
export const NAV: readonly NavItem[] = [
  { to: "/", label: "Overview", permission: "view_dashboard", icon: LayoutDashboard },
  { to: "/sales", label: "Sales", permission: "view_sales", icon: Receipt },
  { to: "/products", label: "Products", permission: "edit_products", icon: Sparkles },
  { to: "/stock", label: "Stock", permission: "count_stock", icon: Boxes },
  { to: "/purchases", label: "Purchases", permission: "manage_purchases", icon: Truck },
  { to: "/customers", label: "Customers", permission: "manage_customers", icon: Users },
  { to: "/expenses", label: "Expenses", permission: "manage_expenses", icon: Wallet },
  { to: "/reports", label: "Reports", permission: "view_reports", icon: BarChart3 },
  { to: "/settings", label: "Settings", permission: "manage_settings", icon: Settings },
  { to: "/staff", label: "Staff", permission: "manage_staff", icon: UserCog },
  { to: "/devices", label: "Devices", permission: "manage_settings", icon: Smartphone },
];

export function navFor(role: Role): NavItem[] {
  return NAV.filter((item) => can(role, item.permission));
}

