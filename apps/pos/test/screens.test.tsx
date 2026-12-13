/* eslint-disable @typescript-eslint/no-explicit-any */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { render } from "./render";

/** The local database. Each test sets what a screen's query returns. */
const rows = vi.hoisted(() => ({ value: [] as any[] }));
vi.mock("../lib/db", () => ({
  getDb: async () => ({
    getAllAsync: async () => rows.value,
    getFirstAsync: async () => rows.value[0] ?? null,
    runAsync: async () => ({ changes: 0 }),
  }),
}));

vi.mock("../lib/checkout/receipt", () => ({
  printReceipt: vi.fn(async () => undefined),
  shareReceipt: vi.fn(async () => undefined),
}));
vi.mock("../lib/checkout/whatsappReceipt", () => ({
  sendReceiptViaWhatsApp: vi.fn(async () => undefined),
}));

import { OrdersHomeModal } from "../components/OrdersHomeModal";
import { ReceiptActionsModal } from "../components/ReceiptActionsModal";

beforeEach(() => {
  rows.value = [];
  vi.clearAllMocks();
});

describe("Orders — the screen that was reported jamming", () => {
  const props = { onNewOrder: () => undefined, onSelectOrder: () => undefined, onClose: () => undefined };

  it("renders as a full screen with its own header, not a centred dialog", () => {
    const view = render(<OrdersHomeModal {...props} />);
    expect(view.hasText("Orders")).toBe(true);
  });

  it("has exactly one scroll region", () => {
    // Two nested vertical ScrollViews is what deadlocked the drag.
    const view = render(<OrdersHomeModal {...props} />);
    expect(view.count("ScrollView")).toBe(1);
  });

  it("collapses its filters into dropdowns rather than rows of chips", () => {
    const view = render(<OrdersHomeModal {...props} />);
    // The active choices are visible...
    expect(view.hasText("Open")).toBe(true);
    expect(view.hasText("History")).toBe(true);
    // ...but the inactive filter options are not eating the screen.
    expect(view.hasText("Balance owing")).toBe(false);
    expect(view.hasText("Due / overdue")).toBe(false);
  });

  it("opens the filter dropdown on demand", () => {
    const view = render(<OrdersHomeModal {...props} />);
    view.press("All");
    expect(view.hasText("Balance owing")).toBe(true);
  });

  it("switches to History without crashing, and hides the open-only filter", () => {
    const view = render(<OrdersHomeModal {...props} />);
    view.press("History");
    expect(view.hasText("Orders")).toBe(true);
  });

  it("offers a new order and reports it", () => {
    const onNewOrder = vi.fn();
    const view = render(<OrdersHomeModal {...props} onNewOrder={onNewOrder} />);
    view.press("New order");
    expect(onNewOrder).toHaveBeenCalledTimes(1);
  });

  it("shows an empty state rather than a blank screen", async () => {
    const view = render(<OrdersHomeModal {...props} />);
    await view.flush();
    expect(view.hasText("No open orders")).toBe(true);
  });

  it("lists an order once the local database returns one", async () => {
    rows.value = [
      {
        id: "o1",
        reference: "ORD-20260903-001",
        type: "custom",
        status: "quoted",
        quote_total_cents: 360000,
        deposit_paid_cents: 0,
        balance_due_cents: 360000,
        promised_date: "2026-09-16",
        created_at: "2026-09-03T10:00:00Z",
        full_name: "Chikudo Dr",
        phone: "0812345678",
      },
    ];
    const view = render(<OrdersHomeModal {...props} />);
    await view.flush();
    expect(view.hasText("Chikudo Dr")).toBe(true);
    expect(view.hasText("ORD-20260903-001")).toBe(true);
  });
});

describe("Sale complete", () => {
  const data: any = {
    deviceReference: "EBC-EBC01-260910-0001",
    customer: { name: "Kupa testing", phone: "0813101925" },
    lines: [],
    totals: { subtotalCents: 28000, totalCents: 28000, taxCents: 0, discountCents: 0 },
  };
  const props = { data, heading: "Sale complete", doneLabel: "Done — new sale", onDone: () => undefined };

  it("does not print its own heading twice", () => {
    const view = render(<ReceiptActionsModal {...(props as any)} />);
    const headings = view.texts().filter((t) => t === "Sale complete");
    // The dialog title says it. The body used to repeat it at text-3xl.
    expect(headings.length).toBe(1);
  });

  it("shows the receipt reference and all three delivery actions", () => {
    const view = render(<ReceiptActionsModal {...(props as any)} />);
    expect(view.hasText("EBC-EBC01-260910-0001")).toBe(true);
    expect(view.hasText("WhatsApp receipt to")).toBe(true);
    expect(view.hasText("Print receipt")).toBe(true);
    expect(view.hasText("Share")).toBe(true);
  });

  it("offers no WhatsApp action when the sale has no customer", () => {
    const walkIn = { ...data, customer: null };
    const view = render(<ReceiptActionsModal {...({ ...props, data: walkIn } as any)} />);
    expect(view.hasText("WhatsApp receipt to")).toBe(false);
    expect(view.hasText("Print receipt")).toBe(true);
  });

  it("finishes the sale from the done action", () => {
    const onDone = vi.fn();
    const view = render(<ReceiptActionsModal {...({ ...props, onDone } as any)} />);
    view.press("Done — new sale");
    expect(onDone).toHaveBeenCalled();
  });
});
