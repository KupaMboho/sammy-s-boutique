import { describe, expect, it } from "vitest";
import { toBase64 } from "../lib/printing/transport";
import { fromBase64 } from "../lib/printing/printQueue";

/**
 * A queued receipt is stored as base64 and printed later. If the round trip is
 * not exact, the customer's receipt comes out as garbage — and it comes out
 * that way only on the retry path, which is the one nobody tests by hand.
 */
describe("queued payload round trip", () => {
  it("survives the ESC/POS preamble", () => {
    const bytes = Uint8Array.from([0x1b, 0x40, 0x1b, 0x61, 0x01, 0x1b, 0x45, 0x01, 0x1d, 0x21, 0x11, 0x0a]);
    expect(Array.from(fromBase64(toBase64(bytes)))).toEqual(Array.from(bytes));
  });

  it("survives every byte value", () => {
    const bytes = Uint8Array.from(Array.from({ length: 256 }, (_, i) => i));
    expect(Array.from(fromBase64(toBase64(bytes)))).toEqual(Array.from(bytes));
  });

  it("survives every padding remainder", () => {
    for (const length of [0, 1, 2, 3, 4, 5, 6, 7, 8]) {
      const bytes = Uint8Array.from(Array.from({ length }, (_, i) => (i * 53) % 256));
      expect(Array.from(fromBase64(toBase64(bytes)))).toEqual(Array.from(bytes));
    }
  });

  it("survives a receipt-sized payload", () => {
    const bytes = Uint8Array.from(Array.from({ length: 1500 }, (_, i) => (i * 31) % 256));
    expect(Array.from(fromBase64(toBase64(bytes)))).toEqual(Array.from(bytes));
  });

  it("agrees with Node's decoder", () => {
    const bytes = Uint8Array.from([0x1b, 0x40, 65, 66, 67, 0x0a, 0xff, 0x00]);
    const encoded = toBase64(bytes);
    expect(Array.from(fromBase64(encoded))).toEqual(Array.from(Buffer.from(encoded, "base64")));
  });
});
