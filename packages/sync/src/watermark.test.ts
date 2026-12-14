import { describe, expect, it } from "vitest";
import { advanceWatermark, decodeCursor, encodeCursor, getWatermark } from "./watermark";

describe("getWatermark", () => {
  it("returns null for a table never synced", () => {
    expect(getWatermark({}, "sales")).toBeNull();
  });

  it("returns the stored value", () => {
    expect(getWatermark({ sales: "x|1" }, "sales")).toBe("x|1");
  });
});

describe("advanceWatermark", () => {
  it("sets a table's watermark without touching others", () => {
    const next = advanceWatermark({ sales: "a|1", products: "b|2" }, "sales", "c|3");
    expect(next).toEqual({ sales: "c|3", products: "b|2" });
  });

  it("is a no-op when the next watermark is null", () => {
    const store = { sales: "a|1" };
    expect(advanceWatermark(store, "sales", null)).toBe(store);
  });
});

describe("cursor", () => {
  it("round-trips the server stamp exactly, microseconds and offset included", () => {
    const cursor = {
      stamp: "2026-12-14T08:15:02.123456+00:00",
      id: "0193b0f4-aaaa-7bbb-8ccc-0123456789ab",
    };
    expect(decodeCursor(encodeCursor(cursor))).toEqual(cursor);
  });

  it("treats a missing or malformed watermark as the start", () => {
    expect(decodeCursor(null)).toBeNull();
    expect(decodeCursor("no-bar")).toBeNull();
    expect(decodeCursor("|id")).toBeNull();
    expect(decodeCursor("stamp|")).toBeNull();
  });
});
