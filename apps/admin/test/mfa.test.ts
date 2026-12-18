import { describe, expect, it } from "vitest";
import { cleanCode, needsCode } from "../src/lib/mfa";

describe("needsCode", () => {
  it("asks for a code only after a password sign-in that can go further", () => {
    expect(needsCode("aal1", "aal2")).toBe(true);
    expect(needsCode("aal2", "aal2")).toBe(false);
    expect(needsCode("aal1", "aal1")).toBe(false);
    expect(needsCode(null, null)).toBe(false);
  });
});

describe("cleanCode", () => {
  it("keeps up to six digits from what was typed or pasted", () => {
    expect(cleanCode("123 456")).toBe("123456");
    expect(cleanCode("12-34-56-78")).toBe("123456");
    expect(cleanCode("abc")).toBe("");
  });
});
