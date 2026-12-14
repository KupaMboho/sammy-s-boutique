import { describe, expect, it } from "vitest";
import { ROLES, can, rolesWith } from "./permissions";

describe("the approved role matrix (2026-12-15)", () => {
  const table: [Parameters<typeof can>[1], boolean, boolean, boolean][] = [
    // permission              owner manager supervisor
    ["view_dashboard", true, true, true],
    ["view_sales", true, true, true],
    ["view_costs", true, true, false],
    ["edit_products", true, true, false],
    ["count_stock", true, true, true],
    ["manage_customers", true, true, true],
    ["manage_purchases", true, true, false],
    ["manage_expenses", true, true, false],
    ["view_reports", true, true, false],
    ["manage_settings", true, false, false],
    ["manage_staff", true, false, false],
  ];

  it.each(table)("%s", (permission, owner, manager, supervisor) => {
    expect([
      can("owner", permission),
      can("manager", permission),
      can("supervisor", permission),
    ]).toEqual([owner, manager, supervisor]);
  });
});

describe("can", () => {
  it("gives an unknown or missing role nothing", () => {
    expect(can(null, "sell")).toBe(false);
    expect(can(undefined, "view_sales")).toBe(false);
    expect(can("Owner" as never, "view_sales")).toBe(false);
  });

  it("lets every role sell", () => {
    for (const role of ROLES) expect(can(role, "sell")).toBe(true);
  });

  it("keeps voids and refunds with the owner and manager until OQ19 is answered", () => {
    expect(rolesWith("void_sale")).toEqual(["owner", "manager"]);
    expect(rolesWith("refund_sale")).toEqual(["owner", "manager"]);
  });
});
