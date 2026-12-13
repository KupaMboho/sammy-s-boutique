/* eslint-disable @typescript-eslint/no-explicit-any */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { render } from "./render";

const rows = vi.hoisted(() => ({ value: [] as any[] }));
vi.mock("../lib/db", () => ({
  getDb: async () => ({
    getAllAsync: async () => rows.value,
    getFirstAsync: async () => rows.value[0] ?? null,
    runAsync: async () => ({ changes: 0 }),
  }),
}));
vi.mock("../lib/sync/failedMutations", () => ({
  loadFailedMutations: async () => [],
  retryFailedMutation: async () => undefined,
  discardFailedMutation: async () => undefined,
}));
vi.mock("../lib/useThisDevice", () => ({ useThisDevice: () => ({ id: "d1", storeId: "s1" }) }));
vi.mock("../lib/hire/hireLineLookup", () => ({
  searchOutstandingHires: async () => [],
  loadHireHistory: async () => [],
}));

import { ParkedSalesModal } from "../components/ParkedSalesModal";
import { CartProvider } from "../lib/cart/CartContext";
import { RecentSalesModal } from "../components/RecentSalesModal";
import { FailedMutationsModal } from "../components/FailedMutationsModal";

beforeEach(() => {
  rows.value = [];
  vi.clearAllMocks();
});

/**
 * The invariant behind the reported jam: a screen must own exactly one vertical
 * scroll region. Two nested ones deadlock the drag on Android, which is how
 * Orders came to be unscrollable.
 */
describe("every list screen owns exactly one scroll region", () => {
  it("Parked sales", () => {
    const view = render(<CartProvider><ParkedSalesModal sales={[]} onClose={() => undefined} /></CartProvider>);
    expect(view.count("ScrollView")).toBe(1);
  });

  it("Recent sales", async () => {
    const view = render(<RecentSalesModal shiftId="sh1" onClose={() => undefined} />);
    await view.flush();
    expect(view.count("ScrollView")).toBe(1);
  });

  it("Failed mutations", async () => {
    const view = render(<FailedMutationsModal onClose={() => undefined} />);
    await view.flush();
    expect(view.count("ScrollView")).toBe(1);
  });
});

describe("Parked sales", () => {
  const sale: any = {
    id: "p1",
    label: null,
    parkedAt: new Date().toISOString(),
    cartJson: JSON.stringify([
      { variantId: "v1", description: "Diploma Gown — Polyester — Diploma — Black", qty: 2, unitPriceCents: 70000 },
    ]),
  };

  it("renders as a screen with its heading and sort control", () => {
    const view = render(<CartProvider><ParkedSalesModal sales={[sale]} onClose={() => undefined} /></CartProvider>);
    expect(view.hasText("Parked sales")).toBe(true);
    // The sort is a dropdown now: only the active option shows.
    expect(view.hasText("Newest")).toBe(true);
    expect(view.hasText("Oldest")).toBe(false);
  });

  it("reveals the other sorts when the dropdown is opened", () => {
    const view = render(<CartProvider><ParkedSalesModal sales={[sale]} onClose={() => undefined} /></CartProvider>);
    view.press("Newest");
    expect(view.hasText("Oldest")).toBe(true);
    expect(view.hasText("Value")).toBe(true);
  });

  it("shows an empty state when nothing is parked", () => {
    const view = render(<CartProvider><ParkedSalesModal sales={[]} onClose={() => undefined} /></CartProvider>);
    expect(view.texts().length).toBeGreaterThan(0);
  });

  it("closes cleanly", () => {
    const onClose = vi.fn();
    const view = render(<CartProvider><ParkedSalesModal sales={[]} onClose={onClose} /></CartProvider>);
    const closer = view.root.root.findAll(
      (n) => typeof n.type === "string" && String(n.type) === "Pressable" && n.props.accessibilityLabel === "Close",
    )[0];
    closer!.props.onPress();
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});

describe("Recent sales", () => {
  it("lists this shift's transactions", async () => {
    rows.value = [
      { id: "t1", device_reference: "EBC-EBC01-260904-0008", type: "sale", total_cents: 200000, occurred_at: "2026-09-04T16:44:09Z", is_voided: 0 },
    ];
    const view = render(<RecentSalesModal shiftId="sh1" onClose={() => undefined} />);
    await view.flush();
    expect(view.hasText("EBC-EBC01-260904-0008")).toBe(true);
  });
});

describe("Failed mutations", () => {
  it("renders with nothing queued", async () => {
    const view = render(<FailedMutationsModal onClose={() => undefined} />);
    await view.flush();
    expect(view.texts().length).toBeGreaterThan(0);
  });
});
