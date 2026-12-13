import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { SEED_PRODUCTS_CSV } from "../seed/products";
import { isSellable, parseSeedCatalogue } from "./catalogue";

const HEADER =
  "name,brand_code,category,variant,sell_price_usd,multibuy_qty,multibuy_price_usd,supplier_cost_zar,pack_size,needs_review,review_note";

describe("seed catalogue file", () => {
  const csv = readFileSync(new URL("../seed/products.csv", import.meta.url), "utf8");

  it("matches the generated module the app imports (run scripts/gen-seed.mjs)", () => {
    expect(SEED_PRODUCTS_CSV).toBe(csv);
  });

  it("parses with no errors", () => {
    const result = parseSeedCatalogue(csv);
    expect(result.errors).toEqual([]);
    expect(result.products).toHaveLength(23);
  });

  it("flags every product for review, because every cost is unconfirmed", () => {
    const { products } = parseSeedCatalogue(csv);
    expect(products.every((p) => p.needsReview)).toBe(true);
  });

  it("keeps unknown sell prices null rather than guessing", () => {
    const { products } = parseSeedCatalogue(csv);
    const unpriced = products.filter((p) => p.sellPriceUsdCents === null).map((p) => p.name);
    expect(unpriced).toEqual([
      "BG Professional Strong File",
      "BG-157 500pcs L French Soft Gel Tips",
      "BG 157 500pcs L French Soft Gel Tips (2nd variant)",
      "BG Nail Deco 2598-1",
      "Variable Speed Rotary Detail (nail drill)",
    ]);
  });

  it("carries the acrylic brush multi-buy rule", () => {
    const brush = parseSeedCatalogue(csv).products.find((p) => p.name === "BG Acrylic Brush");
    expect(brush?.sellPriceUsdCents).toBe(200);
    expect(brush?.multiBuy).toEqual({ qty: 2, priceUsdCents: 300 });
    expect(brush?.listCostZarCents).toBe(600);
    expect(brush?.packSize).toBe(12);
  });
});

describe("parseSeedCatalogue", () => {
  it("rejects a file missing columns", () => {
    expect(parseSeedCatalogue("name,category\nX,gels\n").errors[0]).toMatch(/Missing column/);
  });

  it("reports bad rows by line and imports nothing from them", () => {
    const csv = [
      HEADER,
      "Good,BG,gels,,2.00,,,10,12,no,",
      "Bad cat,BG,glitter,,2.00,,,10,12,no,",
      "Half rule,BG,gels,,2.00,2,,10,12,no,",
      "Rule of one,BG,gels,,2.00,1,1.00,10,12,no,",
      "Bad price,BG,gels,,two,,,10,12,no,",
      "Good,BG,gels,,2.00,,,10,12,no,",
      ",BG,gels,,2.00,,,10,12,no,",
      "Zero pack,BG,gels,,2.00,,,10,0,no,",
      "No saving,BG,gels,,2.00,2,4.00,10,12,no,",
    ].join("\n");
    const result = parseSeedCatalogue(csv);
    expect(result.products.map((p) => p.name)).toEqual(["Good"]);
    expect(result.errors).toHaveLength(8);
    expect(result.errors.some((e) => /less than 2 x the single price/.test(e))).toBe(true);
    expect(result.errors[0]).toMatch(/^Line 3, category/);
    expect(result.errors.some((e) => e.includes("appears twice"))).toBe(true);
  });

  it("forces review when anything is unknown, even if the column says no", () => {
    const csv = [
      HEADER,
      "No cost,BG,gels,,2.00,,,,12,no,",
      "Complete,BG,gels,,2.00,,,10,12,no,",
    ].join("\n");
    const [noCost, complete] = parseSeedCatalogue(csv).products;
    expect(noCost?.needsReview).toBe(true);
    expect(complete?.needsReview).toBe(false);
  });
});

describe("isSellable", () => {
  it("needs an active product with a positive confirmed price", () => {
    expect(isSellable({ sellPriceUsdCents: 200, isActive: true })).toBe(true);
    expect(isSellable({ sellPriceUsdCents: null, isActive: true })).toBe(false);
    expect(isSellable({ sellPriceUsdCents: 0, isActive: true })).toBe(false);
    expect(isSellable({ sellPriceUsdCents: 200, isActive: false })).toBe(false);
  });
});
