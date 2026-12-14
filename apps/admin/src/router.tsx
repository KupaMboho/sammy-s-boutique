import type { Permission } from "@sammys/core";
import { createRootRoute, createRoute, createRouter } from "@tanstack/react-router";
import type { ComponentType } from "react";
import { Guard, Shell } from "./components/Shell";
import { Empty } from "./components/ui";
import { Account } from "./pages/Account";
import { Customers } from "./pages/Customers";
import { Dashboard } from "./pages/Dashboard";
import { Devices } from "./pages/Devices";
import { Expenses } from "./pages/Expenses";
import { Products } from "./pages/Products";
import { Purchases } from "./pages/Purchases";
import { Reports } from "./pages/Reports";
import { SaleDetail } from "./pages/SaleDetail";
import { Sales } from "./pages/Sales";
import { Settings } from "./pages/Settings";
import { Staff } from "./pages/Staff";
import { Stock } from "./pages/Stock";

const root = createRootRoute({
  component: Shell,
  notFoundComponent: () => <Empty>That page does not exist.</Empty>,
});

function page<const P extends string>(path: P, permission: Permission, Page: ComponentType) {
  return createRoute({
    getParentRoute: () => root,
    path,
    component: () => (
      <Guard permission={permission}>
        <Page />
      </Guard>
    ),
  });
}

const saleDetail = createRoute({
  getParentRoute: () => root,
  path: "/sales/$saleId",
  component: function SaleDetailRoute() {
    const { saleId } = saleDetail.useParams();
    return (
      <Guard permission="view_sales">
        <SaleDetail saleId={saleId} />
      </Guard>
    );
  },
});

const account = createRoute({ getParentRoute: () => root, path: "/account", component: Account });

const routeTree = root.addChildren([
  page("/", "view_dashboard", Dashboard),
  page("/sales", "view_sales", Sales),
  saleDetail,
  page("/products", "edit_products", Products),
  page("/stock", "count_stock", Stock),
  page("/purchases", "manage_purchases", Purchases),
  page("/customers", "manage_customers", Customers),
  page("/expenses", "manage_expenses", Expenses),
  page("/reports", "view_reports", Reports),
  page("/settings", "manage_settings", Settings),
  page("/staff", "manage_staff", Staff),
  page("/devices", "manage_settings", Devices),
  account,
]);

export const router = createRouter({ routeTree });

declare module "@tanstack/react-router" {
  interface Register {
    router: typeof router;
  }
}
