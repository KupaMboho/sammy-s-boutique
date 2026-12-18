import { describe, expect, it, vi } from "vitest";

vi.mock("../src/lib/supabase", () => ({ supabase: {} }));
const { fileProblem, squareCrop } = await import("../src/lib/productImages");

describe("squareCrop", () => {
  it("takes the centred square of a wide or tall picture", () => {
    expect(squareCrop(4000, 3000)).toEqual({ sx: 500, sy: 0, side: 3000 });
    expect(squareCrop(1080, 1921)).toEqual({ sx: 0, sy: 420, side: 1080 });
    expect(squareCrop(600, 600)).toEqual({ sx: 0, sy: 0, side: 600 });
  });
});

describe("fileProblem", () => {
  it("accepts JPEG, PNG and WebP under 20 MB", () => {
    expect(fileProblem({ type: "image/jpeg", size: 3_000_000 })).toBeNull();
    expect(fileProblem({ type: "image/webp", size: 10 })).toBeNull();
  });
  it("refuses other types and huge files", () => {
    expect(fileProblem({ type: "image/heic", size: 10 })).toMatch(/JPEG/);
    expect(fileProblem({ type: "image/svg+xml", size: 10 })).toMatch(/JPEG/);
    expect(fileProblem({ type: "image/png", size: 21 * 1024 * 1024 })).toMatch(/too big/);
  });
});
