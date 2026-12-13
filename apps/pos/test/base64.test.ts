import { describe, expect, it } from "vitest";
import { toBase64 } from "../lib/printing/transport";

/**
 * The bytes sent to the printer are control codes, not text — ESC is 0x1b and
 * has no character. Getting the encoding wrong does not fail loudly; it prints
 * garbage on paper in front of a customer, which is the worst place to find out.
 */
describe("toBase64", () => {
  const expected = (bytes: number[]): string => Buffer.from(Uint8Array.from(bytes)).toString("base64");

  it("matches a known encoder on plain text", () => {
    const bytes = [...Buffer.from("EBC GOWNS FLORIDA", "ascii")];
    expect(toBase64(Uint8Array.from(bytes))).toBe(expected(bytes));
  });

  it("survives the ESC/POS control codes", () => {
    // init, centre, bold on, double size, feed — the real preamble.
    const bytes = [0x1b, 0x40, 0x1b, 0x61, 0x01, 0x1b, 0x45, 0x01, 0x1d, 0x21, 0x11, 0x0a];
    expect(toBase64(Uint8Array.from(bytes))).toBe(expected(bytes));
  });

  it("pads correctly at every remainder", () => {
    for (const length of [0, 1, 2, 3, 4, 5, 6, 7]) {
      const bytes = Array.from({ length }, (_, i) => (i * 37) % 256);
      expect(toBase64(Uint8Array.from(bytes))).toBe(expected(bytes));
    }
  });

  it("handles the full byte range and a realistic receipt length", () => {
    const all = Array.from({ length: 256 }, (_, i) => i);
    expect(toBase64(Uint8Array.from(all))).toBe(expected(all));
    const long = Array.from({ length: 1024 }, (_, i) => (i * 7) % 256);
    expect(toBase64(Uint8Array.from(long))).toBe(expected(long));
  });
});
