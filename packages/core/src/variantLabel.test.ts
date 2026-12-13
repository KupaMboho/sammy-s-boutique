import { describe, expect, it } from "vitest";
import { variantDetail, variantLabel } from "./variantLabel";

describe("variantLabel", () => {
  it("distinguishes two gowns that differ only by fabric", () => {
    // The bug this exists to prevent: same product, same size, different price,
    // and until now an identical line on the cart and the receipt.
    const cashmere = variantLabel({ productName: "Attorney Gowns", size: "42", fabric: "Cashmere" });
    const polyester = variantLabel({ productName: "Attorney Gowns", size: "42", fabric: "Polyester" });
    expect(cashmere).not.toBe(polyester);
    expect(cashmere).toContain("Cashmere");
  });

  it("distinguishes two gowns that differ only by cut", () => {
    const oxford = variantLabel({ productName: "Bachelor Gown", size: "42", type: "Oxford" });
    const cambridge = variantLabel({ productName: "Bachelor Gown", size: "42", type: "Cambridge" });
    expect(oxford).not.toBe(cambridge);
  });

  it("puts cut and fabric before colour, since those are what usually differ", () => {
    const label = variantLabel({
      productName: "Bachelor Gown",
      size: "42",
      type: "Oxford",
      fabric: "Cashmere",
      academicLevel: "Bachelor",
      colour: "Black",
    });
    expect(label).toBe("Bachelor Gown — 42 — Oxford — Cashmere — Bachelor — Black");
  });

  it("skips missing and blank parts rather than leaving gaps", () => {
    expect(variantLabel({ productName: "Cap", size: null, type: "  ", colour: "Black" })).toBe("Cap — Black");
  });

  it("never returns an empty string", () => {
    // A blank line on a receipt is worse than a vague one.
    expect(variantLabel({})).toBe("Unnamed item");
  });

  it("takes a separator without changing what it says", () => {
    const variant = { productName: "Cap", size: "S" };
    expect(variantLabel(variant, " · ")).toBe("Cap · S");
  });
});

describe("variantDetail", () => {
  it("omits the product name for lists already grouped by product", () => {
    expect(variantDetail({ productName: "Bachelor Gown", size: "42", fabric: "Cashmere" })).toBe("42 · Cashmere");
  });

  it("says Standard when a product has one undifferentiated variant", () => {
    expect(variantDetail({ productName: "Cap" })).toBe("Standard");
  });
});

describe("hood style and trim", () => {
  it("distinguishes the three degree hoods that carry three different prices", () => {
    // Group A: plain R380, one cord R400, two cords R420. A label that dropped
    // the cording showed a cashier three identical tiles.
    const base = { productName: "Degree Hood", fabric: "Polyester" };
    expect(variantLabel({ ...base, hoodStyle: "one_cord" })).toBe("Degree Hood — Polyester — one cord");
    expect(variantLabel({ ...base, hoodStyle: "two_cords" })).toBe("Degree Hood — Polyester — two cords");
  });

  it("says nothing for a plain hood — plain is the absence of a feature", () => {
    expect(variantLabel({ productName: "Degree Hood", hoodStyle: "plain" })).toBe("Degree Hood");
  });

  it("says nothing for no trim", () => {
    expect(variantLabel({ productName: "Gown", trim: "none" })).toBe("Gown");
  });

  it("names a trim that is actually there", () => {
    expect(variantLabel({ productName: "Masters Hood", trim: "silver" })).toBe("Masters Hood — silver");
  });

  it("keeps cording out of an item that has none", () => {
    expect(variantDetail({ size: "L", fabric: "Cashmere" })).toBe("L · Cashmere");
  });
});
