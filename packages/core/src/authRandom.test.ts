import { describe, expect, it, vi } from "vitest";

const fallback = vi.hoisted(() => ({ fn: null as ((length: number) => number[]) | null }));

vi.mock("bcryptjs", () => ({
  default: {
    setRandomFallback: (fn: (length: number) => number[]) => {
      fallback.fn = fn;
    },
  },
}));

const { setPinRandomSource } = await import("./auth");

describe("setPinRandomSource", () => {
  it("hands bcrypt a fallback that returns plain byte arrays of the asked length", () => {
    const source = vi.fn((length: number) => new Uint8Array(length).fill(7));
    setPinRandomSource(source);
    expect(fallback.fn).not.toBeNull();
    const bytes = fallback.fn?.(16);
    expect(source).toHaveBeenCalledWith(16);
    expect(Array.isArray(bytes)).toBe(true);
    expect(bytes).toHaveLength(16);
    expect(bytes?.every((b) => b === 7)).toBe(true);
  });
});
