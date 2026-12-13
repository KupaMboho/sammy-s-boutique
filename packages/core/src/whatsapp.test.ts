import { describe, expect, it } from "vitest";
import { toWhatsAppNumber } from "./whatsapp";

describe("toWhatsAppNumber", () => {
  it("converts a local ZA number to international form", () => {
    expect(toWhatsAppNumber("082 123 4567")).toBe("27821234567");
  });

  it("strips spaces, dashes and a leading plus", () => {
    expect(toWhatsAppNumber("+27 82-123 4567")).toBe("27821234567");
  });

  it("leaves an already-international number alone", () => {
    expect(toWhatsAppNumber("27821234567")).toBe("27821234567");
  });

  it("handles the 00 international prefix", () => {
    expect(toWhatsAppNumber("0027821234567")).toBe("27821234567");
  });

  it("returns null rather than guessing when there are no digits", () => {
    expect(toWhatsAppNumber("")).toBeNull();
    expect(toWhatsAppNumber("n/a")).toBeNull();
  });
});
