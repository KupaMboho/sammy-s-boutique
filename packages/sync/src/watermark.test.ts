import { describe, expect, it } from "vitest";
import { advanceWatermark, getWatermark, nextWatermarkFromRows } from "./watermark";

describe("getWatermark", () => {
  it("returns null for a table never synced", () => {
    expect(getWatermark({}, "transactions")).toBeNull();
  });

  it("returns the stored value", () => {
    expect(getWatermark({ transactions: "2026-03-10T10:00:00Z" }, "transactions")).toBe(
      "2026-03-10T10:00:00Z",
    );
  });
});

describe("nextWatermarkFromRows", () => {
  it("keeps the current watermark when no rows were pulled", () => {
    expect(nextWatermarkFromRows([], "2026-03-10T10:00:00Z")).toBe("2026-03-10T10:00:00Z");
  });

  it("advances to the max recorded_at across the batch", () => {
    const next = nextWatermarkFromRows(
      [
        { recorded_at: "2026-03-10T10:00:00Z" },
        { recorded_at: "2026-03-10T10:05:00Z" },
        { recorded_at: "2026-03-10T10:02:00Z" },
      ],
      null,
    );
    expect(next).toBe("2026-03-10T10:05:00Z");
  });

  it("never regresses even if a later row has an earlier recorded_at than the current watermark", () => {
    const next = nextWatermarkFromRows([{ recorded_at: "2026-03-10T09:00:00Z" }], "2026-03-10T10:00:00Z");
    expect(next).toBe("2026-03-10T10:00:00Z");
  });

  it("starts from null when nothing has synced yet", () => {
    const next = nextWatermarkFromRows([{ recorded_at: "2026-03-10T10:00:00Z" }], null);
    expect(next).toBe("2026-03-10T10:00:00Z");
  });
});

describe("advanceWatermark", () => {
  it("sets a table's watermark without touching others", () => {
    const store = advanceWatermark({ transactions: "old" }, "payments", "new");
    expect(store).toEqual({ transactions: "old", payments: "new" });
  });

  it("is a no-op when the next watermark is null", () => {
    const store = { transactions: "old" };
    expect(advanceWatermark(store, "transactions", null)).toBe(store);
  });
});
