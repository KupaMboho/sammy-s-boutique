import { describe, expect, it } from "vitest";
import { OVERRIDE_AUDIT_ACTIONS, isOverrideAction, overrideActionLabel } from "./exceptions";

describe("isOverrideAction", () => {
  it("counts the privileged, reason-carrying actions", () => {
    expect(isOverrideAction("discount_applied")).toBe(true);
    expect(isOverrideAction("refund")).toBe(true);
    expect(isOverrideAction("hire_write_off")).toBe(true);
  });

  it("excludes void_sale, which is counted from transactions instead", () => {
    // The bug this guards: a void writes both a transactions row of type
    // 'void' and a void_sale audit row. Counting both showed one void as two
    // exceptions.
    expect(isOverrideAction("void_sale")).toBe(false);
  });

  it("excludes routine order workflow", () => {
    // Moving an order to its next status used to raise a red "manager
    // overrides today" banner on the dashboard.
    expect(isOverrideAction("order_status_changed")).toBe(false);
  });

  it("excludes no_sale", () => {
    expect(isOverrideAction("no_sale")).toBe(false);
  });

  it("ignores unknown actions rather than counting them", () => {
    // A new action added later must not silently inflate the exception count
    // before someone decides whether it belongs.
    expect(isOverrideAction("something_new")).toBe(false);
    expect(isOverrideAction("")).toBe(false);
  });
});

describe("overrideActionLabel", () => {
  it("labels every action it claims to count", () => {
    for (const action of OVERRIDE_AUDIT_ACTIONS) {
      expect(overrideActionLabel(action)).not.toBe(action);
      expect(overrideActionLabel(action).length).toBeGreaterThan(0);
    }
  });

  it("falls back to the raw action rather than showing nothing", () => {
    expect(overrideActionLabel("unmapped_action")).toBe("unmapped_action");
  });
});
