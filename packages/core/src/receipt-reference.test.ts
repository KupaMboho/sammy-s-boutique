import { describe, expect, it } from "vitest";
import {
  formatReceiptReference,
  hasClockDrift,
  parseReceiptReference,
  receiptReferenceSequence,
  saDayStamp,
} from "./receipt-reference";

describe("formatReceiptReference", () => {
  it("builds an offline-generatable reference", () => {
    expect(
      formatReceiptReference({
        deviceCode: "TAB1",
        occurredAt: new Date("2026-03-10T08:30:00Z"),
        localSequence: 42,
      }),
    ).toBe("EBC-TAB1-260310-0042");
  });

  it("uses Africa/Johannesburg, so a late-evening UTC sale keeps the local date", () => {
    // 22:30 UTC on the 9th is 00:30 on the 10th in SAST.
    expect(
      formatReceiptReference({
        deviceCode: "TAB1",
        occurredAt: new Date("2026-03-09T22:30:00Z"),
        localSequence: 1,
      }),
    ).toBe("EBC-TAB1-260310-0001");
  });

  it("rejects a malformed device code", () => {
    expect(() =>
      formatReceiptReference({
        deviceCode: "tab-1",
        occurredAt: new Date("2026-03-10T08:30:00Z"),
        localSequence: 1,
      }),
    ).toThrow(RangeError);
  });

  it("rejects a zero or negative sequence", () => {
    expect(() =>
      formatReceiptReference({
        deviceCode: "TAB1",
        occurredAt: new Date("2026-03-10T08:30:00Z"),
        localSequence: 0,
      }),
    ).toThrow(RangeError);
  });

  it("does not truncate a sequence past four digits", () => {
    expect(
      formatReceiptReference({
        deviceCode: "TAB1",
        occurredAt: new Date("2026-03-10T08:30:00Z"),
        localSequence: 12_345,
      }),
    ).toBe("EBC-TAB1-260310-12345");
  });
});

describe("parseReceiptReference", () => {
  it("round-trips a formatted reference", () => {
    const parts = parseReceiptReference("EBC-TAB1-260310-0042");
    expect(parts?.deviceCode).toBe("TAB1");
    expect(parts?.localSequence).toBe(42);
  });

  it("returns null for anything that is not a reference", () => {
    expect(parseReceiptReference("not-a-reference")).toBeNull();
    expect(parseReceiptReference("EBC-TAB1-2603-0042")).toBeNull();
  });
});

describe("hasClockDrift", () => {
  it("ignores drift under five minutes", () => {
    expect(
      hasClockDrift(new Date("2026-03-10T08:30:00Z"), new Date("2026-03-10T08:32:00Z")),
    ).toBe(false);
  });

  it("flags drift over five minutes in either direction", () => {
    expect(
      hasClockDrift(new Date("2026-03-10T08:30:00Z"), new Date("2026-03-10T08:40:00Z")),
    ).toBe(true);
    expect(
      hasClockDrift(new Date("2026-03-10T08:40:00Z"), new Date("2026-03-10T08:30:00Z")),
    ).toBe(true);
  });
});

describe("working out the next sequence from references already issued", () => {
  it("ignores another device's references", () => {
    // Two tills in one shop share a store but not a sequence.
    expect(receiptReferenceSequence("EBC-TGC01-260922-0007", "EBC01", "260922")).toBe(0);
  });

  it("ignores another day's references", () => {
    expect(receiptReferenceSequence("EBC-EBC01-260921-0009", "EBC01", "260922")).toBe(0);
  });

  it("reads the sequence when the device and day match", () => {
    expect(receiptReferenceSequence("EBC-EBC01-260922-0004", "EBC01", "260922")).toBe(4);
  });

  it("ignores a reference it cannot parse, rather than guessing", () => {
    // A void carries a -VOID suffix and does not occupy a number on the day.
    expect(receiptReferenceSequence("a1b2c3d4-VOID", "EBC01", "260922")).toBe(0);
    expect(receiptReferenceSequence(null, "EBC01", "260922")).toBe(0);
    expect(receiptReferenceSequence("", "EBC01", "260922")).toBe(0);
  });

  it("takes the highest, so a gap cannot reissue a number already used", () => {
    // This is the whole point. A count of rows is one short for every row the
    // device does not hold — every row, on a tablet whose database was
    // cleared — and the counter then restarts at 0001, which the server
    // already has. The sale is refused and never reaches the books.
    const held = ["EBC-EBC01-260922-0001", "EBC-EBC01-260922-0004"];
    const highest = Math.max(...held.map((r) => receiptReferenceSequence(r, "EBC01", "260922")));
    expect(highest).toBe(4);
  });

  it("agrees with the stamp the reference itself is built from", () => {
    // 22:30 UTC is already the next day in Johannesburg. Counting the day in
    // UTC put the sequence and the printed date out of step for two hours.
    const lateEvening = new Date("2026-09-22T22:30:00Z");
    const stamp = saDayStamp(lateEvening);
    const reference = formatReceiptReference({
      deviceCode: "EBC01",
      occurredAt: lateEvening,
      localSequence: 1,
    });
    expect(reference).toContain(stamp);
    expect(receiptReferenceSequence(reference, "EBC01", stamp)).toBe(1);
  });
});
